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
    if (addr) void s.loadNotices();
  }, [s, addr]);
  return v;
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
