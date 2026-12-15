// Everything the app reads. The chain is the source of truth: rounds, designs
// and wallets come from the realm's JSON pages. The checking service adds what
// the chain cannot answer cheaply (a wallet's rounds, check status, past
// arguments) and every such read falls back to the chain or to what this
// browser remembers.
import {
  type DesignsView,
  type MemberView,
  type RoundView,
  type Rpc,
  type WalletView,
  BlockReader,
  NoRound,
  findOpenTx,
  readDesigns,
  readRound,
  readWallet,
} from "@blind-hat/chain";
import { fromBase64 } from "@blind-hat/crypto";
import type { Backend, RoundChecks, WalletRound } from "./backend.ts";
import type { Config } from "./config.ts";
import { Problem } from "./errors.ts";
import { type Notice, notices } from "./notify.ts";
import type { Vault } from "./vault.ts";

export interface Chain {
  height: number;
  /** Block time, Unix seconds: the realm's clock, which every date is judged by. */
  time: number;
}

const knownKey = (cfg: Config, wallet: string): string => `bh1:known:${cfg.chainId}:${cfg.realm}:${wallet}`;

export class Reads {
  readonly cfg: Config;
  readonly rpc: Rpc;
  readonly backend: Backend | null;
  readonly vault: Vault;
  readonly blocks: BlockReader;

  constructor(cfg: Config, rpc: Rpc, backend: Backend | null, vault: Vault) {
    this.cfg = cfg;
    this.rpc = rpc;
    this.backend = backend;
    this.vault = vault;
    this.blocks = new BlockReader(rpc);
  }

  /** A round from the realm. Throws Problem "missing" when there is none. */
  async round(id: number): Promise<RoundView> {
    try {
      return await readRound(this.rpc, this.cfg.realm, id);
    } catch (e) {
      if (e instanceof NoRound) throw new Problem("missing", `There is no round ${id}.`);
      throw new Problem("network", "The chain could not be reached. Try again in a moment.");
    }
  }

  designs(): Promise<DesignsView> {
    return readDesigns(this.rpc, this.cfg.realm);
  }

  wallet(addr: string): Promise<WalletView> {
    return readWallet(this.rpc, this.cfg.realm, addr);
  }

  /** The latest block's height and time. */
  latest(): Promise<Chain> {
    return this.rpc.latest();
  }

  /** The wallet's spendable ugnot. */
  async balance(addr: string): Promise<bigint> {
    const a = await this.rpc.account(addr);
    const m = /(\d+)ugnot/.exec(a.coins);
    return m ? BigInt(m[1]!) : 0n;
  }

  /** The service's checks for a round; null without a service or when it does not know the round yet. */
  async checks(id: number): Promise<RoundChecks | null> {
    if (!this.backend) return null;
    try {
      return await this.backend.round(id);
    } catch {
      return null;
    }
  }

  /** The pieces every opened member sent, in member order, read from their Open transactions. */
  async openPieces(r: RoundView): Promise<{ members: MemberView[]; pieces: Uint8Array[] }> {
    const members = r.members.filter((m) => m.out === "" && m.opened);
    const pieces = await Promise.all(members.map(async (m) => (await findOpenTx(this.blocks, this.cfg.realm, r.id, m)).pieces));
    return { members, pieces };
  }

  /** The current hat's bytes. */
  hat(r: RoundView): Uint8Array {
    return fromBase64(r.hat);
  }

  // --- Rounds this browser knows, for when there is no service

  async remember(wallet: string, id: number): Promise<void> {
    const ids = await this.remembered(wallet);
    if (!ids.includes(id)) await this.vault.put(knownKey(this.cfg, wallet), JSON.stringify([...ids, id].sort((a, b) => a - b)));
  }

  async remembered(wallet: string): Promise<number[]> {
    const raw = await this.vault.get(knownKey(this.cfg, wallet));
    return raw ? (JSON.parse(raw) as number[]) : [];
  }

  /** The wallet's rounds: from the service when it answers, plus any this browser remembers that it has not read yet. */
  async walletRounds(wallet: string): Promise<WalletRound[]> {
    return (await this.listRounds(wallet)).list;
  }

  /** As `walletRounds`, and whether a service that should have answered did not, so the list may be short. */
  private async listRounds(wallet: string): Promise<{ list: WalletRound[]; serviceDown: boolean }> {
    let known: WalletRound[] = [];
    let serviceDown = false;
    if (this.backend) {
      try {
        known = await this.backend.walletRounds(wallet);
        for (const r of known) await this.remember(wallet, r.id);
      } catch {
        // the rounds this browser knows will do, and the reader is told the list may be short
        serviceDown = true;
      }
    }
    const missing = (await this.remembered(wallet)).filter((id) => !known.some((r) => r.id === id));
    const rounds = await Promise.all(missing.map((id) => this.round(id).catch(() => null)));
    const read = rounds
      .filter((r): r is RoundView => r !== null)
      .map((r) => ({
        id: r.id,
        title: r.title,
        occasion: r.occasion,
        phase: r.phase,
        host: r.host,
        roles: [...(r.host === wallet ? ["host"] : []), ...(r.members.some((m) => m.addr === wallet) ? ["member"] : [])],
        exchangeAt: r.exchangeAt,
      }));
    return { list: [...known, ...read], serviceDown };
  }

  /** The wallet's rounds in full, a few at a time; a round that cannot be read is counted, not fatal. */
  async walletRoundViews(wallet: string): Promise<{ rounds: RoundView[]; failed: number; serviceDown: boolean }> {
    const { list, serviceDown } = await this.listRounds(wallet);
    const views: (RoundView | null)[] = new Array(list.length).fill(null);
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < list.length; i = next++) views[i] = await this.round(list[i]!.id).catch(() => null);
    };
    await Promise.all(Array.from({ length: Math.min(4, list.length) }, worker));
    return { rounds: views.filter((r): r is RoundView => r !== null), failed: views.filter((r) => r === null).length, serviceDown };
  }

  /** The wallet's notices: from the service, else worked out here from the rounds this browser knows. */
  async notifications(wallet: string): Promise<Notice[]> {
    if (this.backend) {
      try {
        return await this.backend.notifications(wallet);
      } catch {
        // worked out below
      }
    }
    const [ids, latest, w] = await Promise.all([this.remembered(wallet), this.latest(), this.wallet(wallet).catch(() => null)]);
    const rounds = (await Promise.all(ids.map((id) => this.round(id).catch(() => null)))).filter((r): r is RoundView => r !== null);
    return notices(wallet, rounds, latest.time, new Set(w?.awards.map((a) => a.key) ?? []));
  }
}
