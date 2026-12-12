// "Check it yourself" off the page's thread. It has its own worker, apart from
// the crypto jobs, so a long check never holds up a shuffle and leaving the
// page can stop it at once. It reads the chain and sends nothing.
import { Rpc, RpcError } from "@blind-hat/chain";
import { Backend, type CheckItem, type CheckLine, type Config, Problem, type ProblemKind, Reads, checkMyself, evidenceOf, memoryVault } from "@blind-hat/client";

export interface CheckRequest {
  cfg: Config;
  round: number;
}

export type CheckMessage =
  | { plan: CheckItem[] }
  | { line: CheckLine }
  /** Everything ran. `evidence` is the file to download when a check failed. */
  | { done: true; evidence: string | null }
  | { error: string; kind: ProblemKind | null };

const post = (m: CheckMessage) => self.postMessage(m);

self.onmessage = async (e: MessageEvent<CheckRequest>) => {
  const { cfg, round } = e.data;
  try {
    const reads = new Reads(cfg, new Rpc(cfg.rpc), cfg.backend ? new Backend(cfg.backend) : null, memoryVault());
    const report = await checkMyself(
      cfg,
      reads,
      round,
      (line) => post({ line }),
      (plan) => post({ plan }),
    );
    post({ done: true, evidence: evidenceOf(cfg, report) });
  } catch (err) {
    // A node that stopped answering halfway is the network's fault, in the app's words.
    if (err instanceof RpcError) return post({ error: "The chain could not be reached. Try again in a moment.", kind: "network" });
    post({ error: err instanceof Error ? err.message : String(err), kind: err instanceof Problem ? err.kind : null });
  }
};
