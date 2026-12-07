// Runs checks in a worker thread, so a long mix check (about a minute at 100
// people, calculated) never stalls the HTTP server.
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { type ChangeView, type Finding, checkChange, checkOpen } from "@blind-hat/chain";
import type { RoundRef } from "@blind-hat/crypto";

export type Job =
  | { kind: "change"; ref: RoundRef; change: ChangeView; before: Uint8Array; proof: Uint8Array; after: Uint8Array; leaverY?: Uint8Array }
  | { kind: "open"; ref: RoundRef; at: { step: number; redraws: number }; hat: Uint8Array; who: string; y: Uint8Array; pieces: Uint8Array };

export interface Outcome {
  finding: Finding | null;
  error?: string;
  ms: number;
}

/** Runs one job here, in whichever thread calls it. */
export function runJob(job: Job): Outcome {
  const t0 = performance.now();
  try {
    const finding =
      job.kind === "change"
        ? checkChange(job.ref, job.change, job.before, job.proof, job.after, job.leaverY)
        : checkOpen(job.ref, job.at, job.hat, job.who, job.y, job.pieces);
    return { finding, ms: performance.now() - t0 };
  } catch (e) {
    return { finding: null, error: (e as Error).message, ms: performance.now() - t0 };
  }
}

/** One worker thread, fed one job at a time. */
export class CheckWorker {
  private worker: Worker;
  private next = 0;
  private readonly waiting = new Map<number, (o: Outcome) => void>();

  constructor() {
    this.worker = this.start();
  }

  private start(): Worker {
    const w = new Worker(new URL(import.meta.url));
    w.on("message", ({ id, outcome }: { id: number; outcome: Outcome }) => {
      this.waiting.get(id)?.(outcome);
      this.waiting.delete(id);
    });
    w.on("error", (e) => {
      for (const done of this.waiting.values()) done({ finding: null, error: `worker failed: ${e.message}`, ms: 0 });
      this.waiting.clear();
      this.worker = this.start();
    });
    w.unref();
    return w;
  }

  run(job: Job): Promise<Outcome> {
    const id = this.next++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ id, job });
    });
  }

  get busy(): number {
    return this.waiting.size;
  }

  async stop(): Promise<void> {
    await this.worker.terminate();
  }
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on("message", ({ id, job }: { id: number; job: Job }) => port.postMessage({ id, outcome: runJob(job) }));
}
