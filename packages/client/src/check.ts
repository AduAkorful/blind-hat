// "Check it myself": the checker the service runs, here in the browser. It
// fetches each live change's arguments (from the service when it answers, from
// the chain's blocks otherwise) and each Open's pieces from the blocks, and
// checks every proof. It sends nothing; a finding names the flag that proves it.
import {
  type ChangeResult,
  type ChangeView,
  type MemberView,
  type MsgCall,
  type OpenResult,
  type RoundReport,
  type RoundView,
  type TxSource,
  MSG_CALL,
  blockSource,
  checkRound,
  flagCall,
  hasStarted,
  hatHashBytes,
  hatOf,
  proofOf,
  roundRef,
} from "@blind-hat/chain";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Config } from "./config.ts";
import type { Reads } from "./reads.ts";

/** Prefers the service for change arguments, falling back to blocks per change. */
function source(cfg: Config, reads: Reads, round: number): TxSource {
  const blocks = blockSource(reads.blocks, cfg.realm, round);
  const backend = reads.backend;
  const ref = roundRef(cfg.chainId, cfg.realm, round);
  return {
    async change(c) {
      if (backend) {
        try {
          const a = await backend.change(round, c.step);
          if (a) {
            const msg: MsgCall = { typeUrl: MSG_CALL, caller: a.caller, send: "", maxDeposit: "", pkgPath: cfg.realm, func: a.func, args: a.args };
            const hat = hatOf(msg);
            const proof = proofOf(msg);
            // Only bytes that match the hashes on the chain count: a service with the
            // wrong ones must not make an honest member's card look broken.
            if (hat && proof && bytesToHex(sha256(proof)) === c.proof && hatHashBytes(ref, hat) === c.after) return { hat, proof, txHash: a.txHash };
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

/** One check to run: a change to the hat, or a member's Open. */
export type CheckItem = { kind: "change"; step: number; who: string; name: string; what: ChangeView["kind"] } | { kind: "open"; who: string; name: string };

/** `failed` means the proof is broken; `unchecked` means the check could not run, which says nothing about the proof. */
export type CheckLine = CheckItem & { state: "ok" | "failed" | "unchecked"; ok: boolean; problem: string | null; ms: number };

const nameIn = (r: RoundView, addr: string): string => r.members.find((m) => m.addr === addr)?.name || addr;
const changeItem = (r: RoundView, c: ChangeView): CheckItem => ({ kind: "change", step: c.step, who: c.who, name: nameIn(r, c.who), what: c.kind });
const openItem = (r: RoundView, m: MemberView): CheckItem => ({ kind: "open", who: m.addr, name: nameIn(r, m.addr) });

/** Every check a round needs, in the order checkRound runs them. */
export function checkPlan(r: RoundView): CheckItem[] {
  const changes = [...r.live].sort((a, b) => a.step - b.step).map((c) => changeItem(r, c));
  const opens = hasStarted(r) ? r.members.filter((m) => m.out === "" && m.opened).map((m) => openItem(r, m)) : [];
  return [...changes, ...opens];
}

/** A line per result, such as "Ama ✓". */
export function checkLine(r: RoundView, res: ChangeResult | OpenResult): CheckLine {
  const state = res.error ? "unchecked" : res.finding ? "failed" : "ok";
  const problem = res.error ? `Could not check: ${res.error}` : res.finding ? `Fails: ${res.finding.why}` : null;
  const item = "change" in res ? changeItem(r, res.change) : openItem(r, res.member);
  return { ...item, state, ok: state === "ok", problem, ms: res.ms };
}

/**
 * Checks every live change and, after Start, every Open of a round. `onPlan`
 * gets the whole list before the first check, `onLine` each result as it lands.
 */
export async function checkMyself(cfg: Config, reads: Reads, id: number, onLine?: (l: CheckLine) => void, onPlan?: (items: CheckItem[]) => void): Promise<RoundReport> {
  const r = await reads.round(id);
  onPlan?.(checkPlan(r));
  return checkRound(roundRef(cfg.chainId, cfg.realm, id), r, source(cfg, reads, id), (res) => onLine?.(checkLine(r, res)));
}

/**
 * What proves the failures, as JSON anyone can act on: the round, and for each
 * failure the realm call and arguments that flag it. Null when nothing failed.
 */
export function evidenceOf(cfg: Config, report: RoundReport): string | null {
  const r = report.round;
  const failures = [...report.changes, ...report.opens]
    .filter((x) => x.finding)
    .map((x) => {
      const item = "change" in x ? changeItem(r, x.change) : openItem(r, x.member);
      return { ...item, why: x.finding!.why, txHash: x.txHash ?? null, call: flagCall(r.id, x) };
    });
  if (failures.length === 0) return null;
  const about = "Each failure names the realm call that flags it: send call.func to the realm with call.args in this order. The realm checks the part again itself. Flags close on exchange day.";
  return JSON.stringify({ about, chainId: cfg.chainId, realm: cfg.realm, round: r.id, step: r.step, failures }, null, 2);
}
