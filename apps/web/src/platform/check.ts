// The page's side of check.worker.ts.
import { type CheckItem, type CheckLine, type Config, Problem } from "@blind-hat/client";
import type { CheckMessage, CheckRequest } from "./check.worker.ts";

export interface CheckHandlers {
  onPlan(items: CheckItem[]): void;
  onLine(line: CheckLine): void;
  onDone(evidence: string | null): void;
  onError(e: Error): void;
}

/** Checks a round in a worker of its own. Returns a function that stops it. */
export function startCheck(cfg: Config, round: number, on: CheckHandlers): () => void {
  const worker = new Worker(new URL("./check.worker.ts", import.meta.url), { type: "module" });
  const stop = () => worker.terminate();
  worker.onmessage = (e: MessageEvent<CheckMessage>) => {
    const m = e.data;
    if ("plan" in m) return on.onPlan(m.plan);
    if ("line" in m) return on.onLine(m.line);
    stop();
    if ("done" in m) on.onDone(m.evidence);
    else on.onError(m.kind ? new Problem(m.kind, m.error) : new Error(m.error));
  };
  // The worker's own file did not load, or it broke outside a check.
  worker.onerror = (e) => {
    e.preventDefault();
    stop();
    on.onError(new Error("The checker didn't load. Reload the page and try again."));
  };
  worker.postMessage({ cfg, round } satisfies CheckRequest);
  return stop;
}
