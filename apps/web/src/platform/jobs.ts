// The crypto jobs behind a Web Worker, with the same interface as inlineJobs,
// so a long mix never freezes the page.
import { type CryptoJobs, type JobName, type OnProgress, type Progress, JOB_NAMES } from "@blind-hat/client";

type Reply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string } | { id: number; progress: Progress };

export function workerJobs(): CryptoJobs {
  const worker = new Worker(new URL("./jobs.worker.ts", import.meta.url), { type: "module" });
  let next = 0;
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; onProgress?: OnProgress }>();
  worker.onmessage = (e: MessageEvent<Reply>) => {
    const r = e.data;
    const w = waiting.get(r.id);
    if (!w) return;
    if ("progress" in r) return w.onProgress?.(r.progress);
    waiting.delete(r.id);
    if (r.ok) w.resolve(r.value);
    else w.reject(new Error(r.error));
  };
  const run = (name: JobName, args: unknown[], onProgress?: OnProgress) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++next;
      waiting.set(id, { resolve, reject, ...(onProgress ? { onProgress } : {}) });
      worker.postMessage({ id, name, args });
    });
  const jobs = {} as Record<JobName, (...a: unknown[]) => Promise<unknown>>;
  for (const name of JOB_NAMES) {
    jobs[name] = (...a: unknown[]) => {
      // A trailing function is the progress callback; it stays on this side.
      const last = a[a.length - 1];
      const onProgress = typeof last === "function" ? (last as OnProgress) : undefined;
      return run(name, onProgress ? a.slice(0, -1) : a.filter((x) => x !== undefined), onProgress);
    };
  }
  return jobs as unknown as CryptoJobs;
}
