// The service's checking job: for each round the follower refreshed, check
// every live change and Open it has not checked yet, in step order. On a
// finding, send the Flag that proves it from the service's own wallet. When
// a wind-back waits and the service has the hat, send Restore.
import {
  ChainError,
  type ChangeView,
  type Finding,
  type MemberView,
  type RoundView,
  type Sender,
  flagArgs,
  flagOpenArgs,
  fromHex,
  matchChange,
  matchOpen,
  realmCall,
  restoreArgs,
  roundRef,
  sendCall,
  senderAddress,
} from "@blind-hat/chain";
import { fromBase64 } from "@blind-hat/crypto";
import type { CheckRow, Store } from "./store.ts";
import type { Job, Outcome } from "./worker.ts";

export interface Runner {
  run(job: Job): Promise<Outcome>;
}

export interface Log {
  info(msg: string): void;
  warn(msg: string): void;
}

export const changeKey = (c: ChangeView): string => `change:${c.step}`;
export const openKey = (m: MemberView): string => `open:${m.addr}:${m.openHeight}`;

const nowSec = (): number => Math.floor(Date.now() / 1000);

export class Checker {
  private readonly queue = new Set<number>();
  private running: Promise<void> | null = null;
  /** Restores already sent, by round and wanted hash, so one is not sent twice. */
  private readonly restored = new Set<string>();

  private readonly store: Store;
  private readonly runner: Runner;
  private readonly opts: { chainId: string; realm: string; sender: Sender | null; log: Log };

  constructor(store: Store, runner: Runner, opts: { chainId: string; realm: string; sender: Sender | null; log: Log }) {
    this.store = store;
    this.runner = runner;
    this.opts = opts;
  }

  /** Asks for a round to be checked; returns when every queued round is done. */
  schedule(ids: number[]): Promise<void> {
    for (const id of ids) this.queue.add(id);
    this.running ??= this.drain().finally(() => (this.running = null));
    return this.running;
  }

  get queued(): number {
    return this.queue.size;
  }

  private async drain(): Promise<void> {
    while (this.queue.size > 0) {
      const id = this.queue.values().next().value!;
      this.queue.delete(id);
      try {
        await this.checkRound(id);
      } catch (e) {
        this.opts.log.warn(`round ${id}: ${(e as Error).message}`);
      }
    }
  }

  /** Checks what is new in one round. Stops after the first finding: an upheld flag changes what is live. */
  async checkRound(id: number): Promise<void> {
    const round = await this.store.round(id);
    if (!round || round.cancelled) return;
    const ref = roundRef(this.opts.chainId, this.opts.realm, id);

    for (const c of [...round.live].sort((a, b) => a.step - b.step)) {
      const key = changeKey(c);
      if (done(await this.store.check(id, key))) continue;
      const row = await this.checkChange(round, c);
      if (row.status === "failed" || row.status === "flagged") return;
    }

    if (round.startedAt !== 0) {
      const hat = fromBase64(round.hat);
      for (const m of round.members.filter((m) => m.out === "" && m.opened)) {
        const key = openKey(m);
        if (done(await this.store.check(id, key))) continue;
        const tx = matchOpen(await this.store.callsAt(m.openHeight), id, m);
        if (!tx) {
          await this.save(id, key, { finding: null, error: "the Open transaction was not found", ms: 0 });
          continue;
        }
        const out = await this.runner.run({ kind: "open", ref, at: round, hat, who: m.addr, y: fromHex(m.y), pieces: tx.pieces });
        const row = await this.save(id, key, out);
        if (out.finding?.kind === "flagOpen") {
          await this.flag(round, row, "FlagOpen", flagOpenArgs(id, m.addr, out.finding.k, tx.pieces));
          return;
        }
      }
    }

    await this.restore(round);
  }

  private async checkChange(round: RoundView, c: ChangeView): Promise<CheckRow> {
    const id = round.id;
    const key = changeKey(c);
    const before = await this.store.hat(id, c.before);
    if (!before) return this.save(id, key, { finding: null, error: "the hat it built on was not found", ms: 0 });
    const tx = matchChange(await this.store.callsAt(c.height), id, c);
    if (!tx) return this.save(id, key, { finding: null, error: "the transaction was not found", ms: 0 });
    const leaver = c.kind === "leave" ? round.members.find((m) => m.addr === c.who) : undefined;
    const ref = roundRef(this.opts.chainId, this.opts.realm, id);
    const out = await this.runner.run({
      kind: "change",
      ref,
      change: c,
      before,
      proof: tx.proof,
      after: tx.hat,
      ...(leaver ? { leaverY: fromHex(leaver.y) } : {}),
    });
    this.opts.log.info(`round ${id} step ${c.step} ${c.kind} ${c.who}: ${out.error ?? out.finding?.why ?? "ok"} (${(out.ms / 1000).toFixed(1)} s)`);
    const row = await this.save(id, key, out);
    if (out.finding?.kind === "flag") await this.flag(round, row, "Flag", flagArgs(id, c.step, out.finding.part, out.finding.k, before, tx.proof, tx.hat));
    return (await this.store.check(id, key)) ?? row;
  }

  private async save(round: number, key: string, out: Outcome): Promise<CheckRow> {
    const row: Omit<CheckRow, "at"> = {
      round,
      key,
      status: out.error ? "error" : out.finding ? "failed" : "ok",
      finding: out.finding,
      error: out.error ?? null,
      ms: out.ms,
      flagTx: null,
      flagError: null,
    };
    await this.store.putCheck(row);
    return { ...row, at: nowSec() };
  }

  /** Sends a flag, unless there is no key or flags have closed. A flag that fails in simulation is recorded, not sent. */
  private async flag(round: RoundView, row: CheckRow, func: "Flag" | "FlagOpen", args: string[]): Promise<void> {
    const sender = this.opts.sender;
    const why = (row.finding as Finding).why;
    if (!sender) {
      this.opts.log.warn(`round ${round.id} ${row.key}: ${why}; no CHECKER_KEY, so no flag sent`);
      return;
    }
    if (nowSec() >= round.exchangeAt) {
      await this.store.putCheck({ ...row, flagError: "flags closed on exchange day" });
      return;
    }
    try {
      const sent = await sendCall(sender, realmCall(senderAddress(sender), this.opts.realm, func, args));
      if (sent.error) throw new ChainError(sent.error, sent.log);
      await this.store.putCheck({ ...row, status: "flagged", flagTx: sent.hash });
      this.opts.log.info(`round ${round.id} ${row.key}: flagged (${why}) in ${sent.hash}, ${sent.gasUsed} gas`);
    } catch (e) {
      await this.store.putCheck({ ...row, flagError: (e as Error).message });
      this.opts.log.warn(`round ${round.id} ${row.key}: the flag was not sent: ${(e as Error).message}`);
    }
  }

  private async restore(round: RoundView): Promise<void> {
    const sender = this.opts.sender;
    if (!sender || !round.waiting || !round.want) return;
    const tag = `${round.id}:${round.want}`;
    if (this.restored.has(tag)) return;
    const hat = await this.store.hat(round.id, round.want);
    if (!hat) {
      this.opts.log.warn(`round ${round.id}: a wind-back waits for a hat the service does not have`);
      return;
    }
    this.restored.add(tag);
    try {
      const sent = await sendCall(sender, realmCall(senderAddress(sender), this.opts.realm, "Restore", restoreArgs(round.id, hat)));
      if (sent.error) throw new ChainError(sent.error, sent.log);
      this.opts.log.info(`round ${round.id}: restored the hat in ${sent.hash}`);
    } catch (e) {
      this.restored.delete(tag);
      this.opts.log.warn(`round ${round.id}: Restore was not sent: ${(e as Error).message}`);
    }
  }
}

/** A check that needs no more work. Errors are retried when the round next refreshes. */
const done = (c: CheckRow | null): boolean => c !== null && c.status !== "pending" && c.status !== "error";
