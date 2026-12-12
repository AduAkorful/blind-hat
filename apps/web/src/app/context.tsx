import type { RoundView } from "@blind-hat/chain";
import { type Notice, type OnProgress, type Problem, type Progress } from "@blind-hat/client";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Loaded, type Services, type WalletState, asProblem } from "./services.ts";

const Ctx = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <Ctx.Provider value={services}>{children}</Ctx.Provider>;
}

export function useServices(): Services {
  const s = useContext(Ctx);
  if (!s) throw new Error("useServices outside ServicesProvider");
  return s;
}

export function useWallet(): WalletState {
  const s = useServices();
  return useSyncExternalStore(
    (l) => s.wallet.subscribe(l),
    () => s.wallet.get(),
  );
}

/** A round, kept fresh while the chain changes it. */
export function useRound(id: number): Loaded<RoundView> & { refresh: () => void } {
  const s = useServices();
  const store = s.round(id);
  const v = useSyncExternalStore(
    useCallback((l: () => void) => store.subscribe(l), [store]),
    () => store.get(),
  );
  return { ...v, refresh: () => void s.loadRound(id) };
}

/** The connected wallet's notices. */
export function useNotices(): Loaded<Notice[]> {
  const s = useServices();
  const v = useSyncExternalStore(
    (l) => s.notices.subscribe(l),
    () => s.notices.get(),
  );
  const addr = useWallet().address;
  useEffect(() => {
    // Every screen's top bar asks, so only read when nothing has been read yet.
    const now = s.notices.get();
    if (addr && !now.value && !now.loading) void s.loadNotices();
  }, [s, addr]);
  return v;
}

/** The ids of notices this wallet has looked at. */
export function useSeen(): ReadonlySet<string> {
  const s = useServices();
  return useSyncExternalStore(
    (l) => s.seen.subscribe(l),
    () => s.seen.get(),
  );
}

/** Whether browser notifications are on for this wallet. */
export function useBrowserNotify(): boolean {
  const s = useServices();
  return useSyncExternalStore(
    (l) => s.browserNotify.subscribe(l),
    () => s.browserNotify.get(),
  );
}

export interface Job<T> {
  state: "idle" | "running" | "done" | "failed";
  progress: Progress | null;
  result: T | null;
  error: Problem | null;
  /** Runs the step; a second run while one is going is ignored. */
  run: (step: (onProgress: OnProgress) => Promise<T>) => Promise<T | null>;
  reset: () => void;
}

/** A step that takes a while, such as shuffling in, with its progress. */
export function useJob<T>(): Job<T> {
  const [st, set] = useState<Omit<Job<T>, "run" | "reset">>({ state: "idle", progress: null, result: null, error: null });
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(async (step: (onProgress: OnProgress) => Promise<T>) => {
    if (running.current) return null;
    running.current = true;
    set({ state: "running", progress: null, result: null, error: null });
    try {
      const result = await step((p) => alive.current && set((x) => ({ ...x, progress: p })));
      if (alive.current) set({ state: "done", progress: null, result, error: null });
      return result;
    } catch (e) {
      if (alive.current) set({ state: "failed", progress: null, result: null, error: asProblem(e) });
      return null;
    } finally {
      running.current = false;
    }
  }, []);
  const reset = useCallback(() => set({ state: "idle", progress: null, result: null, error: null }), []);
  return { ...st, run, reset };
}

/**
 * Whether Adena is in this browser. It adds itself after the page loads, so
 * this looks for a few seconds before saying it is missing.
 */
export function useAdena(): "looking" | "here" | "missing" {
  const has = () => typeof (globalThis as { adena?: unknown }).adena === "object";
  const [state, setState] = useState<"looking" | "here" | "missing">(has() ? "here" : "looking");
  useEffect(() => {
    if (state !== "looking") return;
    let tries = 0;
    const t = setInterval(() => {
      if (has()) setState("here");
      else if (++tries >= 8) setState("missing");
      else return;
      clearInterval(t);
    }, 500);
    return () => clearInterval(t);
  }, [state]);
  return state;
}

/** Runs a read whenever its key changes; the last answer wins. */
export function useRead<T>(key: string | null, read: () => Promise<T>): Loaded<T> & { again: () => void } {
  const [v, set] = useState<Loaded<T>>({ value: null, error: null, loading: key !== null });
  const [n, bump] = useState(0);
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    if (key === null) return;
    let live = true;
    set((p) => ({ ...p, loading: true }));
    latest.current().then(
      (value) => live && set({ value, error: null, loading: false }),
      (e: unknown) => live && set((p) => ({ value: p.value, error: asProblem(e), loading: false })),
    );
    return () => {
      live = false;
    };
  }, [key, n]);
  return { ...v, again: () => bump((x) => x + 1) };
}

/** The time in Unix seconds, ticking every `every` ms, so dates on screen move on by themselves. */
export function useNow(every = 30_000): number {
  const [t, set] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const i = setInterval(() => set(Math.floor(Date.now() / 1000)), every);
    return () => clearInterval(i);
  }, [every]);
  return t;
}
