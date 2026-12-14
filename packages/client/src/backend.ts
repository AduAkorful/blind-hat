// The checking service's HTTP API, for the app. The service is a convenience:
// every read here also has a chain-only path in reads.ts, and the app keeps
// working when the service is down.
import { type ChangeView, type RoundView } from "@blind-hat/chain";
import { fromBase64, toBase64 } from "@blind-hat/crypto";
import { Problem } from "./errors.ts";
import type { Notice } from "./notify.ts";

export type CheckStatus = "pending" | "ok" | "failed" | "flagged" | "stale";

export interface CheckView {
  status: CheckStatus;
  finding?: unknown;
  error?: string | null;
  ms?: number;
  flagTx?: string | null;
  flagError?: string | null;
}

export interface RoundChecks {
  round: RoundView;
  /** The service's own wallet, which sends flags; null when it only watches. */
  checker: string | null;
  checks: {
    changes: ({ step: number } & CheckView)[];
    opens: ({ addr: string } & CheckView)[];
  };
}

export interface ChangeArgs {
  change: ChangeView;
  txHash: string;
  height: number;
  func: string;
  caller: string;
  args: string[];
}

export interface WalletRound {
  id: number;
  title: string;
  occasion: string;
  phase: string;
  host: string;
  roles: string[];
  exchangeAt: number;
}

export interface RelayInput {
  round: number;
  who: string;
  name: string;
  linkKey: Uint8Array;
  sig: Uint8Array;
}

type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** How long a read waits: a free host that has gone to sleep can take a minute to wake, and the chain can answer instead. */
const READ_WAIT_MS = 6000;

export class Backend {
  readonly url: string;
  private readonly fetch: Fetch;
  private readonly waitMs: number;

  constructor(url: string, fetchFn: Fetch = (u, i) => globalThis.fetch(u, i), waitMs = READ_WAIT_MS) {
    this.url = url.replace(/\/$/, "");
    this.fetch = fetchFn;
    this.waitMs = waitMs;
  }

  private async get<T>(path: string): Promise<T | null> {
    let res;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // The request itself goes on, so it still wakes a sleeping service for the next read.
      const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("late")), this.waitMs)));
      res = await Promise.race([this.fetch(`${this.url}${path}`), late]);
    } catch {
      throw new Problem("network", "The checking service could not be reached.");
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Problem("network", `The checking service answered ${res.status}${body.error ? `: ${body.error}` : ""}.`);
    return body as T;
  }

  /** Whether the service answers, and how far it has read. */
  health(): Promise<{ ok: boolean; height: number; tip: number; queued: number; checking: number } | null> {
    return this.get("/healthz");
  }

  /** A round with the service's check status for each live change and Open; null when it does not know the round yet. */
  round(id: number): Promise<RoundChecks | null> {
    return this.get(`/rounds/${id}`);
  }

  /** The arguments of the transaction behind a change, for checking it here. */
  change(id: number, step: number): Promise<ChangeArgs | null> {
    return this.get(`/rounds/${id}/changes/${step}`);
  }

  /** Hat bytes by their hash (hex). */
  async hat(id: number, hash: string): Promise<Uint8Array | null> {
    const r = await this.get<{ hat: string }>(`/rounds/${id}/hats/${hash}`);
    return r ? fromBase64(r.hat) : null;
  }

  async walletRounds(addr: string): Promise<WalletRound[]> {
    return (await this.get<WalletRound[]>(`/wallets/${addr}/rounds`)) ?? [];
  }

  async notifications(addr: string): Promise<Notice[]> {
    return (await this.get<Notice[]>(`/wallets/${addr}/notifications`)) ?? [];
  }

  /** Asks the service to send a link request for a joiner with no GNOT. Returns the transaction hash. */
  async relay(r: RelayInput): Promise<string> {
    let res;
    try {
      res = await this.fetch(`${this.url}/relay`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ round: r.round, who: r.who, name: r.name, linkKey: toBase64(r.linkKey), sig: toBase64(r.sig) }),
      });
    } catch {
      throw new Problem("network", "The checking service could not be reached to send your request.");
    }
    const body = (await res.json().catch(() => ({}))) as { tx?: string; error?: string };
    if (!res.ok || !body.tx) throw new Problem("refused", body.error ? `The checking service did not send your request: ${body.error}.` : "The checking service did not send your request.");
    return body.tx;
  }
}
