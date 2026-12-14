// Builds the phase 1 client once, and keeps the wallet and the rounds a screen
// is looking at in small stores. No React here, so the hooks stay thin.
import { Rpc } from "@blind-hat/chain";
import {
  type App,
  type Config,
  type CryptoJobs,
  type Notice,
  type Signer,
  type SignerKind,
  type Vault,
  type AdenaClient,
  Backend,
  Problem,
  Reads,
  Store,
  accountOn,
  adenaFrom,
  adenaSigner,
  connect,
  dailyCap,
  forgetSessionKey,
  keySigner,
  loadSessionKey,
  newSessionKey,
  registerWithAdena,
  revokeWithAdena,
  saveSessionKey,
  sessionLine,
  sessionState,
  watch,
} from "@blind-hat/client";
import type { RoundView } from "@blind-hat/chain";
import { keepSeen, noticeWords, noticePath, toAnnounce } from "./notices.ts";

export interface WalletState {
  /**
   * none: this browser has never connected a wallet;
   * known: it has, but the wallet is not connected in this visit;
   * connecting: waiting for the wallet;
   * ready: calls can be signed.
   */
  status: "none" | "known" | "connecting" | "ready";
  address: string | null;
  kind: SignerKind | null;
  signer: Signer | null;
  /** The browser's own signing key, when it is registered and has allowance left. */
  quick: Signer | null;
}

export interface Loaded<T> {
  value: T | null;
  error: Problem | null;
  loading: boolean;
}

const empty = <T>(): Loaded<T> => ({ value: null, error: null, loading: true });

export const asProblem = (e: unknown): Problem =>
  e instanceof Problem ? e : new Problem("network", e instanceof Error ? e.message : "Something went wrong. Try again.");

/** What the profile says about this browser's signing key. */
export type SigningView =
  | { state: "unavailable" }
  | { state: "unknown" }
  | { state: "off" }
  | { state: "on"; left: bigint; line: string }
  | { state: "expired" | "elsewhere" | "spent"; line: string };

/** Notifications exist in this browser and the person has allowed them. */
const browserNotificationsAllowed = (): boolean => typeof Notification !== "undefined" && Notification.permission === "granted";

const RECONNECT_WAIT_MS = 5_000;

/** Adena, which adds itself to the page a moment after it loads; null when it has not after a few seconds. */
async function adenaSoon(): Promise<AdenaClient | null> {
  for (let i = 0; i < 20; i++) {
    const client = adenaFrom((globalThis as { adena?: unknown }).adena);
    if (client) return client;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

export class Services {
  readonly cfg: Config;
  readonly rpc: Rpc;
  readonly backend: Backend | null;
  readonly vault: Vault;
  readonly reads: Reads;
  readonly jobs: CryptoJobs;
  readonly wallet: Store<WalletState>;
  readonly notices = new Store<Loaded<Notice[]>>({ value: null, error: null, loading: false });
  /** Ids of the notices this wallet has looked at, kept in the vault. */
  readonly seen = new Store<ReadonlySet<string>>(new Set());
  /** Whether this wallet asked for browser notifications, and this browser has allowed them. */
  readonly browserNotify = new Store<boolean>(false);
  /** Notices already shown in a browser notification, or that were there when the app opened. */
  private announced: Set<string> | null = null;
  private readonly rounds = new Map<number, Store<Loaded<RoundView>>>();
  private stopWatch: (() => void) | null = null;
  private adena: AdenaClient | null = null;

  constructor(cfg: Config, vault: Vault, jobs: CryptoJobs, known: { address: string; kind: SignerKind } | null) {
    this.cfg = cfg;
    this.rpc = new Rpc(cfg.rpc);
    this.backend = cfg.backend ? new Backend(cfg.backend) : null;
    this.vault = vault;
    this.reads = new Reads(cfg, this.rpc, this.backend, vault);
    this.jobs = jobs;
    this.wallet = new Store<WalletState>({
      status: known ? "known" : "none",
      address: known?.address ?? null,
      kind: known?.kind ?? null,
      signer: null,
      quick: null,
    });
    // Already known from a past visit: what was seen is there before anyone reconnects.
    if (known) void this.loadSeen(known.address);
  }

  static knownKey = (chainId: string) => `bh1:wallet:${chainId}`;

  /** The client's App for a flow. Throws Problem "wallet" until a wallet is connected. */
  app(log?: (line: string) => void): App {
    const w = this.wallet.get();
    if (!w.signer) throw new Problem("wallet", "Connect a wallet first.");
    return { cfg: this.cfg, reads: this.reads, backend: this.backend, vault: this.vault, jobs: this.jobs, wallet: w.signer, quick: w.quick, log };
  }

  /** Asks Adena for the wallet, and uses this browser's signing key when it has one. */
  async connectAdena(): Promise<void> {
    const client = adenaFrom((globalThis as { adena?: unknown }).adena);
    if (!client) throw new Problem("wallet", "Adena is not installed in this browser.");
    const before = this.wallet.get();
    this.wallet.set({ ...before, status: "connecting" });
    try {
      const acc = await connect(client, this.cfg.chainId);
      this.adena = client;
      await this.useSigner(adenaSigner(client, this.rpc, this.cfg.chainId, acc.address));
    } catch (e) {
      this.wallet.set(before);
      throw asProblem(e);
    }
  }

  /**
   * Picks up the wallet from the last visit without asking anything: Adena
   * remembers the pages it is connected to. When it is locked, missing or on
   * another wallet or network, the top bar keeps its Reconnect button.
   */
  async reconnect(): Promise<void> {
    const before = this.wallet.get();
    if (before.status !== "known" || before.kind !== "adena") return;
    this.wallet.set({ ...before, status: "connecting" });
    try {
      const client = await adenaSoon();
      if (!client) throw new Problem("wallet", "Adena is not installed in this browser.");
      const late = new Promise<never>((_, no) => setTimeout(() => no(new Problem("wallet", "Adena did not answer.")), RECONNECT_WAIT_MS));
      const acc = await Promise.race([accountOn(client, this.cfg.chainId), late]);
      if (acc.address !== before.address) throw new Problem("wallet", "The active wallet in Adena changed. Connect again.");
      this.adena = client;
      await this.useSigner(adenaSigner(client, this.rpc, this.cfg.chainId, acc.address));
    } catch {
      if (this.wallet.get().status === "connecting") this.wallet.set(before);
    }
  }

  /** Signs as this signer from now on, and remembers its address for the next visit. */
  async useSigner(signer: Signer): Promise<void> {
    let quick: Signer | null = null;
    const key = signer.kind === "adena" ? await loadSessionKey(this.vault, this.cfg.chainId, signer.address) : null;
    if (key) {
      const s = await sessionState(this.rpc, this.cfg.realm, signer.address, key).catch(() => null);
      if (s?.state === "ready") quick = keySigner(this.rpc, this.cfg.chainId, key.secret, signer.address);
    }
    await this.vault.put(Services.knownKey(this.cfg.chainId), JSON.stringify({ address: signer.address, kind: signer.kind }));
    this.wallet.set({ status: "ready", address: signer.address, kind: signer.kind, signer, quick });
    void this.loadSeen(signer.address).then(() => this.loadNotices());
  }

  private seenKey = (addr: string) => `bh1:seen:${this.cfg.chainId}:${addr}`;
  private notifyKey = (addr: string) => `bh1:notify:${this.cfg.chainId}:${addr}`;

  private async loadSeen(addr: string): Promise<void> {
    const raw = await this.vault.get(this.seenKey(addr));
    const ids = raw ? (JSON.parse(raw) as string[]) : [];
    this.seen.set(new Set(ids));
    const on = (await this.vault.get(this.notifyKey(addr))) === "on";
    this.browserNotify.set(on && browserNotificationsAllowed());
    this.announced = null;
  }

  /** Marks notices as seen, and remembers it. */
  async markSeen(ids: readonly string[]): Promise<void> {
    const addr = this.wallet.get().address;
    if (!addr || ids.length === 0) return;
    const next = new Set([...this.seen.get(), ...ids]);
    this.seen.set(next);
    const live = this.notices.get().value;
    // Keep only ids still in the list, so the stored set cannot grow without end.
    await this.vault.put(this.seenKey(addr), JSON.stringify(live ? keepSeen(live, next) : [...next]));
  }

  /**
   * Turns browser notifications on or off. Turning on asks the browser's
   * permission once. "denied" when the person said no, "unsupported" when this
   * browser has none.
   */
  async setBrowserNotify(on: boolean): Promise<"on" | "off" | "denied" | "unsupported"> {
    const addr = this.wallet.get().address;
    if (!addr) throw new Problem("wallet", "Connect a wallet first.");
    if (!on) {
      await this.vault.put(this.notifyKey(addr), "off");
      this.browserNotify.set(false);
      return "off";
    }
    if (typeof Notification === "undefined") return "unsupported";
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") return "denied";
    await this.vault.put(this.notifyKey(addr), "on");
    this.browserNotify.set(true);
    // What is already waiting is not news.
    this.announced = new Set((this.notices.get().value ?? []).map((n) => n.id));
    return "on";
  }

  /** Shows a browser notification for each new notice that asks something, while this tab is in the background. */
  private async announce(list: Notice[]): Promise<void> {
    const first = this.announced === null;
    const done = (this.announced ??= new Set(list.map((n) => n.id)));
    if (first || !this.browserNotify.get() || !browserNotificationsAllowed()) {
      for (const n of list) done.add(n.id);
      return;
    }
    const fresh = toAnnounce(list, this.seen.get(), done);
    for (const n of list) done.add(n.id);
    if (fresh.length === 0 || document.visibilityState === "visible") return;
    const addr = this.wallet.get().address;
    const rounds = addr ? await this.reads.walletRounds(addr).catch(() => []) : [];
    for (const n of fresh.slice(0, 3)) {
      const info = rounds.find((r) => r.id === n.round) ?? null;
      const w = noticeWords(n, info);
      const note = new Notification(info?.title || "Blind Hat", { body: w.text, tag: n.id });
      note.onclick = () => {
        window.focus();
        window.location.assign(noticePath(n));
      };
    }
  }

  /** Whether a step should offer to let this browser sign: Adena is in use and has no working key here. */
  offersSigning(): boolean {
    const w = this.wallet.get();
    return w.kind === "adena" && !w.quick && this.adena !== null;
  }

  /** What this browser's signing key can do now, for the profile. "off" when there is none or the wallet is not Adena. */
  async signing(): Promise<SigningView> {
    const w = this.wallet.get();
    if (w.kind !== "adena" || !w.address) return { state: "unavailable" };
    const key = await loadSessionKey(this.vault, this.cfg.chainId, w.address);
    if (!key) return { state: "off" };
    const s = await sessionState(this.rpc, this.cfg.realm, w.address, key).catch(() => null);
    if (!s) return { state: "unknown" };
    if (s.state === "ready") return { state: "on", left: s.left, line: sessionLine(s) };
    return { state: s.state === "missing" ? "off" : s.state, line: sessionLine(s) };
  }

  /**
   * Turns this browser's signing key off: Adena revokes it on the chain, then
   * the browser forgets it. If Adena declines, nothing changes. A key the chain
   * no longer knows is only forgotten.
   */
  async stopSigning(): Promise<void> {
    const w = this.wallet.get();
    if (w.kind !== "adena" || !w.address) throw new Problem("wallet", "Connect a wallet first.");
    const key = await loadSessionKey(this.vault, this.cfg.chainId, w.address);
    if (key) {
      const known = await sessionState(this.rpc, this.cfg.realm, w.address, key).then((s) => s.state !== "missing", () => true);
      if (known) {
        if (!this.adena) throw new Problem("wallet", "Connect Adena to turn this off.");
        await revokeWithAdena(this.adena, this.rpc, w.address, key);
      }
      await forgetSessionKey(this.vault, this.cfg.chainId, w.address);
    }
    this.wallet.set({ ...this.wallet.get(), quick: null });
  }

  /** What this browser's key may spend a day, in ugnot, at today's gas price. */
  async signingCap(): Promise<bigint> {
    return dailyCap(await this.rpc.gasPrice());
  }

  /**
   * One Adena approval registers a key that only this browser holds, for this
   * realm only, with a daily limit. "unsupported" when this Adena cannot sign
   * it; the app then asks Adena at each step.
   */
  async allowSigning(): Promise<"allowed" | "unsupported"> {
    const w = this.wallet.get();
    if (w.kind !== "adena" || !w.signer || !this.adena) throw new Problem("wallet", "Connect a wallet first.");
    const key = newSessionKey();
    const res = await registerWithAdena(this.adena, this.rpc, w.signer.address, key, this.cfg.realm);
    if (res === "unsupported") return "unsupported";
    await saveSessionKey(this.vault, this.cfg.chainId, w.signer.address, key);
    this.wallet.set({ ...this.wallet.get(), quick: keySigner(this.rpc, this.cfg.chainId, key.secret, w.signer.address) });
    return "allowed";
  }

  /** Forgets the wallet in this browser. Round secrets stay in the vault. */
  async forgetWallet(): Promise<void> {
    await this.vault.delete(Services.knownKey(this.cfg.chainId));
    this.wallet.set({ status: "none", address: null, kind: null, signer: null, quick: null });
    this.notices.set({ value: null, error: null, loading: false });
    this.seen.set(new Set());
    this.browserNotify.set(false);
    this.announced = null;
  }

  /** The store for one round, loading it the first time it is asked for. */
  round(id: number): Store<Loaded<RoundView>> {
    let s = this.rounds.get(id);
    if (!s) {
      s = new Store(empty<RoundView>());
      this.rounds.set(id, s);
      void this.loadRound(id);
      this.startWatch();
    }
    return s;
  }

  async loadRound(id: number): Promise<void> {
    const s = this.rounds.get(id);
    if (!s) return;
    s.set((p) => ({ ...p, loading: true }));
    try {
      const value = await this.reads.round(id);
      s.set({ value, error: null, loading: false });
    } catch (e) {
      s.set((p) => ({ value: p.value, error: asProblem(e), loading: false }));
    }
  }

  async loadNotices(): Promise<void> {
    const addr = this.wallet.get().address;
    if (!addr) return;
    this.notices.set((p) => ({ ...p, loading: true }));
    try {
      const value = await this.reads.notifications(addr);
      this.notices.set({ value, error: null, loading: false });
      void this.announce(value);
    } catch (e) {
      this.notices.set((p) => ({ value: p.value, error: asProblem(e), loading: false }));
    }
  }

  /** Follows the chain while any round is on screen; a round a block touched is read again. */
  private startWatch(): void {
    if (this.stopWatch) return;
    this.stopWatch = watch(this.rpc, this.cfg.realm, {
      every: 3000,
      onRounds: (ids) => {
        for (const id of ids) if (this.rounds.has(id)) void this.loadRound(id);
        if (ids.length) void this.loadNotices();
      },
      onError: () => {},
    });
  }
}
