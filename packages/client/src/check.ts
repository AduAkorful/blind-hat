// "Check it myself": the checker the service runs, here in the browser. It
// fetches each live change's arguments (from the service when it answers, from
// the chain's blocks otherwise) and each Open's pieces from the blocks, and
// checks every proof. It sends nothing; a finding names the flag that proves it.
import {
  type ChangeResult,
  type Finding,
  type MsgCall,
  type OpenResult,
  type RoundReport,
  type RoundView,
  type TxSource,
  MSG_CALL,
  blockSource,
  checkRound,
  hatOf,
  proofOf,
  roundRef,
} from "@blind-hat/chain";
import type { Config } from "./config.ts";
import type { Reads } from "./reads.ts";

/** Prefers the service for change arguments, falling back to blocks per change. */
function source(cfg: Config, reads: Reads, round: number): TxSource {
  const blocks = blockSource(reads.blocks, cfg.realm, round);
  const backend = reads.backend;
  return {
    async change(c) {
      if (backend) {
        try {
          const a = await backend.change(round, c.step);
          if (a) {
            const msg: MsgCall = { typeUrl: MSG_CALL, caller: a.caller, send: "", maxDeposit: "", pkgPath: cfg.realm, func: a.func, args: a.args };
            const hat = hatOf(msg);
            const proof = proofOf(msg);
            // The checker matches the hat against the stored hash; the proof's hash is checked here.
            if (hat && proof) return { hat, proof, txHash: a.txHash };
          }
        } catch {
          // read it from the blocks instead
        }
      }
      return blocks.change(c);
    },
    open: (m) => blocks.open(m),
  };
}

export type CheckLine =
  | { kind: "change"; step: number; who: string; name: string; what: string; ok: boolean; problem: string | null; ms: number }
  | { kind: "open"; who: string; name: string; ok: boolean; problem: string | null; ms: number };

/** A line per result for the waiting room, such as "Ama ✓". */
export function checkLine(r: RoundView, res: ChangeResult | OpenResult): CheckLine {
  const nameOf = (addr: string) => r.members.find((m) => m.addr === addr)?.name || addr;
  const problem = res.error ? `Could not check: ${res.error}` : res.finding ? `Fails: ${describe(res.finding)}` : null;
  if ("change" in res) {
    return { kind: "change", step: res.change.step, who: res.change.who, name: nameOf(res.change.who), what: res.change.kind, ok: !problem, problem, ms: res.ms };
  }
  return { kind: "open", who: res.member.addr, name: nameOf(res.member.addr), ok: !problem, problem, ms: res.ms };
}

function describe(f: Finding): string {
  switch (f.kind) {
    case "flag":
      return `${f.part} ${f.k}: ${f.why}`;
    case "flagOpen":
      return `piece ${f.k}: ${f.why}`;
    case "unflaggable":
      return f.why;
  }
}

/** Checks every live change and, after Start, every Open of a round. */
export async function checkMyself(cfg: Config, reads: Reads, id: number, onLine?: (l: CheckLine) => void): Promise<RoundReport> {
  const r = await reads.round(id);
  return checkRound(roundRef(cfg.chainId, cfg.realm, id), r, source(cfg, reads, id), (res) => onLine?.(checkLine(r, res)));
}
