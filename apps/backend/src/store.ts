// What the service keeps, whichever database holds it. Everything in it can be
// rebuilt from the chain, so losing it only costs a catch-up from START_HEIGHT.
// Two versions: SQLite on a local disk (development, tests, and a fallback),
// and SurrealDB over the network, so a free host that wipes its disk loses nothing.
import type { RealmCall, RoundView } from "@blind-hat/chain";

/** One check of a change or an Open, as the service keeps it. */
export interface CheckRow {
  round: number;
  /** `change:<step>` or `open:<address>:<open height>`. */
  key: string;
  /** pending, ok, failed (a finding), flagged (a flag was sent), error (could not check). */
  status: "pending" | "ok" | "failed" | "flagged" | "error";
  finding: unknown;
  error: string | null;
  ms: number;
  flagTx: string | null;
  flagError: string | null;
  at: number;
}

export interface RelayRow {
  round: number;
  who: string;
  ip: string;
  at: number;
  status: "sent" | "refused" | "failed";
  tx: string | null;
  error: string | null;
}


export interface Store {
  close(): Promise<void>;
  /** The last block processed, or null before the first. */
  cursor(): Promise<number | null>;
  /** A block's calls and the new cursor, together: a restart never sees one without the other. */
  commitBlock(calls: RealmCall[], height: number): Promise<void>;
  /** Stores realm calls, and the hat each hat-changing call carried. */
  addCalls(calls: RealmCall[]): Promise<void>;
  /** The award keys a wallet has claimed, from its indexed ClaimAward calls. */
  claimedAwards(addr: string): Promise<Set<string>>;
  hat(round: number, hash: string): Promise<Uint8Array | null>;
  /** The realm calls at a height, as fetch's matchers take them. */
  callsAt(height: number): Promise<RealmCall[]>;
  putRound(view: RoundView, height: number): Promise<void>;
  round(id: number): Promise<RoundView | null>;
  /** Rounds that are not over, for the periodic refresh. */
  activeRoundIds(): Promise<number[]>;
  roundsOf(addr: string): Promise<{ round: RoundView; roles: string[] }[]>;
  check(round: number, key: string): Promise<CheckRow | null>;
  checks(round: number): Promise<CheckRow[]>;
  putCheck(c: Omit<CheckRow, "at">): Promise<void>;
  pendingChecks(): Promise<number>;
  addRelay(r: RelayRow): Promise<void>;
  /** Relays sent or tried since a time, by IP address or by round. */
  relaysSince(since: number, by: { ip: string } | { round: number }): Promise<number>;
}

/** Whether a round is over, so it needs no more refreshing. */
export const isOver = (phase: string): boolean => phase === "Cancelled" || phase === "Finished";

const now = (): number => Math.floor(Date.now() / 1000);
export { now };
