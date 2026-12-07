// Turning a round report into lines, JSON, and the Flag call that proves a
// finding. Kept apart from main.ts so it can be tested without a chain.
import { type ChangeResult, type OpenResult, type RoundReport, flagArgs, flagOpenArgs, reportClean } from "@blind-hat/chain";

/** The most gas a flag is given: the largest measured upheld flag at 100 people was 385M. */
export const FLAG_GAS = 1_000_000_000n;

const secs = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

const isChange = (r: ChangeResult | OpenResult): r is ChangeResult => "change" in r;

/** One line per checked change or Open. */
export function line(r: ChangeResult | OpenResult): string {
  const what = isChange(r) ? `step ${String(r.change.step).padEnd(4)} ${r.change.kind.padEnd(5)} ${r.change.who}` : `open      ${"".padEnd(5)} ${r.member.addr}`;
  const status = r.error ? `ERROR ${r.error}` : r.finding ? `FAIL  ${r.finding.why}` : "ok";
  return `${what}  ${status}  (${secs(r.ms)})`;
}

/** The realm call that proves a finding, or null when no call can. */
export function flagCall(report: RoundReport, r: ChangeResult | OpenResult): { func: "Flag" | "FlagOpen"; args: string[] } | null {
  const id = report.round.id;
  if (isChange(r)) {
    if (r.finding?.kind !== "flag" || !r.evidence) return null;
    const e = r.evidence;
    return { func: "Flag", args: flagArgs(id, r.change.step, r.finding.part, r.finding.k, e.before, e.proof, e.after) };
  }
  if (r.finding?.kind !== "flagOpen" || !r.pieces) return null;
  return { func: "FlagOpen", args: flagOpenArgs(id, r.member.addr, r.finding.k, r.pieces) };
}

export interface CallLine {
  /** Files to write: name and contents. */
  files: { name: string; text: string }[];
  command: string;
}

/**
 * A gnokey line that sends the call. Long arguments (hats, proofs, pieces) go
 * to files the line reads with $(cat …), because they are too long to paste.
 */
export function gnokeyLine(call: { func: string; args: string[] }, o: { realm: string; rpc: string; chainId: string; dir: string; prefix: string; feeUgnot: bigint }): CallLine {
  const files: CallLine["files"] = [];
  const quoted = call.args.map((a, i) => {
    if (a.length <= 80) return `-args ${shellQuote(a)}`;
    const name = `${o.prefix}-arg${i}.b64`;
    files.push({ name, text: a });
    return `-args "$(cat ${shellQuote(`${o.dir}/${name}`)})"`;
  });
  const command = [
    "gnokey maketx call",
    `-pkgpath ${shellQuote(o.realm)}`,
    `-func ${call.func}`,
    ...quoted,
    `-gas-wanted ${FLAG_GAS}`,
    `-gas-fee ${o.feeUgnot}ugnot`,
    "-broadcast",
    `-chainid ${shellQuote(o.chainId)}`,
    `-remote ${shellQuote(o.rpc)}`,
    "YOUR_KEY",
  ].join(" \\\n  ");
  return { files, command };
}

const shellQuote = (s: string): string => (/^[A-Za-z0-9._\/:=@+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** The summary under the lines. */
export function summary(report: RoundReport): string {
  const all = [...report.changes, ...report.opens];
  const failed = all.filter((r) => r.finding).length;
  const errors = all.filter((r) => r.error).length;
  const parts = [`round ${report.round.id} (${report.round.phase}): ${report.changes.length} changes and ${report.opens.length} opens checked`];
  if (reportClean(report)) parts.push("every check passed");
  if (failed) parts.push(`${failed} failed`);
  if (errors) parts.push(`${errors} could not be checked`);
  if (report.round.waiting) parts.push(report.restoreHat ? "a wind-back is waiting and its hat was found" : "a wind-back is waiting and its hat was not found");
  return parts.join("; ");
}

/** 0 when every check passed, 1 when one failed, 2 when one could not run. */
export function exitCode(report: RoundReport): 0 | 1 | 2 {
  const all = [...report.changes, ...report.opens];
  if (all.some((r) => r.finding)) return 1;
  if (all.some((r) => r.error)) return 2;
  return 0;
}

/** The report as JSON, with each finding's call arguments inline. */
export function toJson(report: RoundReport): unknown {
  const call = (r: ChangeResult | OpenResult) => flagCall(report, r);
  return {
    round: report.round.id,
    phase: report.round.phase,
    clean: reportClean(report),
    changes: report.changes.map((r) => ({
      step: r.change.step,
      kind: r.change.kind,
      who: r.change.who,
      txHash: r.txHash ?? null,
      ms: Math.round(r.ms),
      finding: r.finding,
      error: r.error ?? null,
      call: call(r),
    })),
    opens: report.opens.map((r) => ({
      who: r.member.addr,
      txHash: r.txHash ?? null,
      ms: Math.round(r.ms),
      finding: r.finding,
      error: r.error ?? null,
      call: call(r),
    })),
    waiting: report.round.waiting,
    restoreHat: report.restoreHat ? Buffer.from(report.restoreHat).toString("base64") : null,
  };
}
