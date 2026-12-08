// A small observable store and a watcher that keeps rounds fresh. No state
// library: screens subscribe to the keys they show.
import { type Rpc, touchedRounds } from "@blind-hat/chain";

export type Listener<T> = (value: T) => void;

export class Store<T> {
  private value: T;
  private readonly listeners = new Set<Listener<T>>();

  constructor(initial: T) {
    this.value = initial;
  }

  get(): T {
    return this.value;
  }

  set(next: T | ((prev: T) => T)): void {
    const v = typeof next === "function" ? (next as (prev: T) => T)(this.value) : next;
    if (Object.is(v, this.value)) return;
    this.value = v;
    for (const l of [...this.listeners]) l(v);
  }

  /** Calls l on every change; returns the unsubscribe function. */
  subscribe(l: Listener<T>): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export interface WatchOptions {
  /** Milliseconds between height checks. */
  every?: number;
  /** Called with the rounds a new block touched. */
  onRounds(ids: number[], height: number): void;
  /** Called with each new block's height and time. */
  onBlock?(height: number, time: number): void;
  onError?(e: unknown): void;
}

/**
 * Polls the chain's height and reads each new block, reporting the rounds it
 * touched. Starts at the current height. Returns a stop function.
 */
export function watch(rpc: Rpc, pkg: string, opts: WatchOptions): () => void {
  const every = opts.every ?? 2000;
  let stopped = false;
  let seen = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tick = async () => {
    try {
      const { height, time } = await rpc.latest();
      if (seen < 0) seen = height;
      // After a long sleep, skip to the tip instead of reading every block missed.
      if (height - seen > 50) {
        seen = height - 1;
        opts.onRounds([], height);
      }
      while (!stopped && seen < height) {
        seen++;
        const ids = touchedRounds(await rpc.block(seen), pkg);
        if (ids.length) opts.onRounds(ids, seen);
      }
      opts.onBlock?.(height, time);
    } catch (e) {
      opts.onError?.(e);
    }
    if (!stopped) timer = setTimeout(tick, every);
  };
  void tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
