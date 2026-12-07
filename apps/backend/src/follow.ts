// Following the chain: read each new block, keep the realm's successful
// calls and the hats they carry, and refresh the rounds they touched from
// the realm's own JSON.
import { NoRound, type Rpc, readRound, realmCalls, touchedRounds } from "@blind-hat/chain";
import type { Log } from "./checker.ts";
import type { Store } from "./db.ts";

/** Blocks read before the touched rounds are refreshed, while catching up. */
const BATCH = 100;
/** How often rounds that are not over are refreshed anyway, since their phase moves with time. */
const REFRESH_SECONDS = 300;

export class Follower {
  private readonly rpc: Rpc;
  private readonly store: Store;
  private readonly realm: string;
  private readonly startHeight: number;
  private readonly log: Log;
  private lastSweep = 0;
  tip = 0;

  constructor(rpc: Rpc, store: Store, realm: string, startHeight: number, log: Log) {
    this.rpc = rpc;
    this.store = store;
    this.realm = realm;
    this.startHeight = startHeight;
    this.log = log;
  }

  /** The height processed so far. */
  get height(): number {
    return this.store.cursor() ?? this.startHeight - 1;
  }

  /**
   * Reads up to one batch of new blocks and refreshes the rounds they touched.
   * Returns the rounds refreshed, so the checker can look at them.
   */
  async tick(): Promise<number[]> {
    this.tip = await this.rpc.height();
    const from = this.height + 1;
    const to = Math.min(this.tip, from + BATCH - 1);
    const touched = new Set<number>();
    for (let h = from; h <= to; h++) {
      const block = await this.rpc.block(h);
      const calls = realmCalls(block, this.realm);
      const ids = touchedRounds(block, this.realm);
      this.store.tx(() => {
        this.store.addCalls(calls);
        this.store.setCursor(h);
      });
      for (const id of ids) touched.add(id);
    }
    const now = Math.floor(Date.now() / 1000);
    if (now - this.lastSweep >= REFRESH_SECONDS) {
      for (const id of this.store.activeRoundIds()) touched.add(id);
      this.lastSweep = now;
    }
    const refreshed: number[] = [];
    for (const id of [...touched].sort((a, b) => a - b)) {
      try {
        this.store.putRound(await readRound(this.rpc, this.realm, id), to);
        refreshed.push(id);
      } catch (e) {
        if (!(e instanceof NoRound)) this.log.warn(`round ${id}: refresh failed: ${(e as Error).message}`);
      }
    }
    return refreshed;
  }

  /** True when the last tick reached the chain's tip. */
  get caughtUp(): boolean {
    return this.height >= this.tip;
  }
}
