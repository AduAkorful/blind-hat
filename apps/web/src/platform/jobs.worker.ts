// Runs the crypto jobs off the page's thread. Messages are
// { id, name, args } in and { id, ok, value | error } or { id, progress } out.
import { type JobName, inlineJobs } from "@blind-hat/client";

interface Request {
  id: number;
  name: JobName;
  args: unknown[];
}

self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, name, args } = e.data;
  const progress = (p: unknown) => self.postMessage({ id, progress: p });
  try {
    const job = inlineJobs[name] as (...a: unknown[]) => Promise<unknown>;
    // The jobs that report progress take it as their last argument.
    const takesProgress = name === "join" || name === "mix" || name === "leave" || name === "open";
    const value = await job(...(takesProgress ? [...args, progress] : args));
    self.postMessage({ id, ok: true, value });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
