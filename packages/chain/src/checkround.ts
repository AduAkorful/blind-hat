// Checking a whole round: find the bytes behind every live change and Open,
// then run the checker on each. Where the bytes come from is up to the caller:
// blocks over RPC for the command, the service's own index for the service.
import { type RoundRef, fromBase64 } from "@blind-hat/crypto";
import { type Finding, HatBook, checkChange, checkOpen, fromHex, hatHashBytes } from "./check.ts";
import { type ChangeTx, type BlockReader, findChangeTx, findOpenTx } from "./fetch.ts";
import { type ChangeView, type MemberView, type RoundView, flagArgs, flagOpenArgs } from "./realm.ts";

/** Where the transaction bytes come from. */
export interface TxSource {
  /** The new hat and proof of a change. */
  change(c: ChangeView): Promise<Pick<ChangeTx, "hat" | "proof"> & { txHash?: string }>;
  /** The pieces a member opened with. */
  open(m: MemberView): Promise<{ pieces: Uint8Array; txHash?: string }>;
}

/** Reads the transactions from blocks over RPC. */
export function blockSource(reader: BlockReader, pkg: string, round: number): TxSource {
  return {
    change: async (c) => {
      const t = await findChangeTx(reader, pkg, round, c);
      return { hat: t.hat, proof: t.proof, txHash: t.call.txHash };
    },
    open: async (m) => {
      const t = await findOpenTx(reader, pkg, round, m);
      return { pieces: t.pieces, txHash: t.call.txHash };
    },
  };
}

export interface ChangeResult {
  change: ChangeView;
  txHash?: string;
  finding: Finding | null;
  /** Set when the check could not run, such as a transaction that was not found. */
  error?: string;
  ms: number;
  /** The bytes a Flag call needs, when there is a finding. */
  evidence?: { before: Uint8Array; proof: Uint8Array; after: Uint8Array };
}

export interface OpenResult {
  member: MemberView;
  txHash?: string;
  finding: Finding | null;
  error?: string;
  ms: number;
  pieces?: Uint8Array;
}

export interface RoundReport {
  round: RoundView;
  changes: ChangeResult[];
  opens: OpenResult[];
  /** The hat a waiting wind-back needs, if one is waiting and it was found. */
  restoreHat?: Uint8Array;
}

export const roundRef = (chainId: string, pkg: string, id: number): RoundRef => ({ chainId, realm: pkg, round: BigInt(id) });

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The round's opening phase: Start has happened and pieces are being sent. */
export const hasStarted = (r: RoundView): boolean => r.startedAt !== 0;

/**
 * Fills a hat book with every hat the live changes built on, and the hat a
 * waiting wind-back needs. Each is the hat some earlier change made, or the
 * empty hat. Fetches only the transactions it needs. A transaction that can't
 * be read throws, unless `onMissing` takes the error and the rest goes on.
 */
export async function fillHatBook(ref: RoundRef, round: RoundView, source: TxSource, onMissing?: (c: ChangeView, e: unknown) => void): Promise<HatBook> {
  const book = new HatBook(ref);
  const need = new Set(round.live.map((c) => c.before));
  if (round.waiting && round.want) need.add(round.want);
  for (const h of [...need]) if (book.get(h)) need.delete(h);
  const seen = new Set<number>();
  for (const c of [...round.history].reverse()) {
    if (need.size === 0) break;
    if (!need.has(c.after) || seen.has(c.step)) continue;
    seen.add(c.step);
    try {
      const t = await source.change(c);
      if (book.add(t.hat) === c.after) need.delete(c.after);
    } catch (e) {
      if (!onMissing) throw e;
      onMissing(c, e);
    }
  }
  return book;
}

/**
 * Checks every live change in step order, then, after Start, every Open.
 * `onResult` sees each result as it comes, for progress output.
 */
export async function checkRound(
  ref: RoundRef,
  round: RoundView,
  source: TxSource,
  onResult?: (r: ChangeResult | OpenResult) => void,
): Promise<RoundReport> {
  // One transaction a node can't give back leaves only the checks that need it undone.
  const book = await fillHatBook(ref, round, source, () => {});
  const byAddr = new Map(round.members.map((m) => [m.addr, m]));
  const changes: ChangeResult[] = [];
  for (const c of [...round.live].sort((a, b) => a.step - b.step)) {
    const t0 = performance.now();
    const res: ChangeResult = { change: c, finding: null, ms: 0 };
    try {
      const before = book.get(c.before);
      if (!before) throw new Error("the hat it built on was not found");
      const t = await source.change(c);
      if (t.txHash) res.txHash = t.txHash;
      if (hatHashBytes(ref, t.hat) !== c.after) throw new Error("the transaction's hat does not match the stored hash");
      book.add(t.hat);
      const y = c.kind === "leave" ? byAddr.get(c.who)?.y : undefined;
      res.finding = checkChange(ref, c, before, t.proof, t.hat, y ? fromHex(y) : undefined);
      if (res.finding) res.evidence = { before, proof: t.proof, after: t.hat };
    } catch (e) {
      res.error = message(e);
    }
    res.ms = performance.now() - t0;
    changes.push(res);
    onResult?.(res);
  }

  const opens: OpenResult[] = [];
  if (hasStarted(round)) {
    const hat = fromBase64(round.hat);
    for (const m of round.members.filter((m) => m.out === "" && m.opened)) {
      const t0 = performance.now();
      const res: OpenResult = { member: m, finding: null, ms: 0 };
      try {
        const t = await source.open(m);
        if (t.txHash) res.txHash = t.txHash;
        res.finding = checkOpen(ref, round, hat, m.addr, fromHex(m.y), t.pieces);
        if (res.finding) res.pieces = t.pieces;
      } catch (e) {
        res.error = message(e);
      }
      res.ms = performance.now() - t0;
      opens.push(res);
      onResult?.(res);
    }
  }

  const report: RoundReport = { round, changes, opens };
  const restore = round.waiting && round.want ? book.get(round.want) : undefined;
  if (restore) report.restoreHat = restore;
  return report;
}

/** The realm call that proves a finding, or null when no call can. */
export function flagCall(round: number, r: ChangeResult | OpenResult): { func: "Flag" | "FlagOpen"; args: string[] } | null {
  if ("change" in r) {
    if (r.finding?.kind !== "flag" || !r.evidence) return null;
    const e = r.evidence;
    return { func: "Flag", args: flagArgs(round, r.change.step, r.finding.part, r.finding.k, e.before, e.proof, e.after) };
  }
  if (r.finding?.kind !== "flagOpen" || !r.pieces) return null;
  return { func: "FlagOpen", args: flagOpenArgs(round, r.member.addr, r.finding.k, r.pieces) };
}

/** True when every check ran and passed. */
export const reportClean = (r: RoundReport): boolean => [...r.changes, ...r.opens].every((x) => !x.finding && !x.error);
