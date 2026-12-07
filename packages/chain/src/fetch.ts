// Finding the transactions behind a round. The realm keeps only hashes and the
// block height of each change; the hats, proofs and pieces stay in the
// transactions, where anyone can read them back.
import { fromBase64, toBase64 } from "@blind-hat/crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { ChangeKind, ChangeView, MemberView } from "./realm.ts";
import type { Block, Rpc } from "./rpc.ts";
import { type MsgCall, decodeTx, isCall } from "./tx.ts";

/** One successful call to the realm. */
export interface RealmCall {
  height: number;
  time: number;
  txIndex: number;
  msgIndex: number;
  /** The transaction hash, base64, as `tx?hash=` takes it. */
  txHash: string;
  msg: MsgCall;
}

export const txHash = (bytes: Uint8Array): Uint8Array => sha256(bytes);

/** The successful calls to pkg in a block. */
export function realmCalls(block: Block, pkg: string): RealmCall[] {
  const out: RealmCall[] = [];
  for (const t of block.txs) {
    if (t.error !== null) continue;
    let tx;
    try {
      tx = decodeTx(t.bytes);
    } catch {
      continue; // not a transaction this codec reads; it cannot be a realm call
    }
    const hash = toBase64(txHash(t.bytes));
    tx.msgs.forEach((m, msgIndex) => {
      if (isCall(m) && m.pkgPath === pkg) out.push({ height: block.height, time: block.time, txIndex: t.index, msgIndex, txHash: hash, msg: m });
    });
  }
  return out;
}

const FUNC: Record<ChangeKind, string> = { join: "Join", leave: "Leave", mix: "Mix" };

/** Where each call that changes the hat carries the new hat and its proof. */
const HAT_ARG: Record<string, number> = { Join: 4, Leave: 1, Mix: 2, Restore: 1 };
const PROOF_ARG: Record<string, number> = { Join: 5, Leave: 2, Mix: 3 };

/** The hat a call put in place (Join, Leave, Mix or Restore), or null. */
export function hatOf(msg: MsgCall): Uint8Array | null {
  const i = HAT_ARG[msg.func];
  const a = i === undefined ? undefined : msg.args[i];
  if (a === undefined) return null;
  try {
    return fromBase64(a);
  } catch {
    return null;
  }
}

/** The proof a Join, Leave or Mix carried, or null. */
export function proofOf(msg: MsgCall): Uint8Array | null {
  const i = PROOF_ARG[msg.func];
  const a = i === undefined ? undefined : msg.args[i];
  return a === undefined ? null : fromBase64(a);
}

/** The pieces an Open carried. */
export const piecesOf = (msg: MsgCall): Uint8Array | null => (msg.func === "Open" && msg.args[2] !== undefined ? fromBase64(msg.args[2]) : null);

/** The round id a call names: its first argument for every Blind Hat round call. */
export function roundOf(msg: MsgCall): number | null {
  const a = msg.args[0];
  return a !== undefined && /^\d+$/.test(a) ? Number(a) : null;
}

export class MissingTx extends Error {}

/** Reads blocks, keeping the ones already read. */
export class BlockReader {
  private readonly blocks = new Map<number, Promise<Block>>();
  readonly rpc: Rpc;
  constructor(rpc: Rpc) {
    this.rpc = rpc;
  }
  block(height: number): Promise<Block> {
    let b = this.blocks.get(height);
    if (!b) {
      b = this.rpc.block(height);
      b.catch(() => this.blocks.delete(height));
      this.blocks.set(height, b);
    }
    return b;
  }
}

export interface ChangeTx {
  call: RealmCall;
  hat: Uint8Array;
  proof: Uint8Array;
}

/**
 * The transaction that made a change: in the block at its height, a
 * successful call by the same wallet whose proof hashes to the stored hash.
 */
export async function findChangeTx(reader: BlockReader, pkg: string, round: number, c: ChangeView): Promise<ChangeTx> {
  const found = matchChange(realmCalls(await reader.block(c.height), pkg), round, c);
  if (!found) throw new MissingTx(`no ${FUNC[c.kind]} by ${c.who} with that proof at height ${c.height}`);
  return found;
}

/** Among the calls at a change's height, the one that made it. */
export function matchChange(calls: RealmCall[], round: number, c: ChangeView): ChangeTx | null {
  for (const call of calls) {
    const m = call.msg;
    if (m.func !== FUNC[c.kind] || m.caller !== c.who || roundOf(m) !== round) continue;
    const proof = proofOf(m);
    const hat = hatOf(m);
    if (proof && hat && bytesToHex(sha256(proof)) === c.proof) return { call, hat, proof };
  }
  return null;
}

/** The pieces a member opened with, found at their Open's height. */
export async function findOpenTx(reader: BlockReader, pkg: string, round: number, m: MemberView): Promise<OpenTx> {
  const found = matchOpen(realmCalls(await reader.block(m.openHeight), pkg), round, m);
  if (!found) throw new MissingTx(`no Open by ${m.addr} with those pieces at height ${m.openHeight}`);
  return found;
}

export interface OpenTx {
  call: RealmCall;
  pieces: Uint8Array;
}

/** Among the calls at a member's Open height, their Open. */
export function matchOpen(calls: RealmCall[], round: number, m: MemberView): OpenTx | null {
  for (const call of calls) {
    if (call.msg.caller !== m.addr || roundOf(call.msg) !== round) continue;
    const pieces = piecesOf(call.msg);
    if (pieces && bytesToHex(sha256(pieces)) === m.pieces) return { call, pieces };
  }
  return null;
}

/** An event a realm emitted with chain.Emit. */
export interface RealmEvent {
  height: number;
  txIndex: number;
  type: string;
  attrs: Record<string, string>;
}

/** The events pkg emitted in a block's successful transactions. */
export function realmEvents(block: Block, pkg: string): RealmEvent[] {
  const out: RealmEvent[] = [];
  for (const t of block.txs) {
    if (t.error !== null) continue;
    for (const e of t.events) {
      const ev = e as { type?: unknown; pkg_path?: unknown; attrs?: { key?: unknown; value?: unknown }[] };
      if (ev.pkg_path !== pkg || typeof ev.type !== "string") continue;
      const attrs: Record<string, string> = {};
      for (const a of ev.attrs ?? []) if (typeof a.key === "string" && typeof a.value === "string") attrs[a.key] = a.value;
      out.push({ height: block.height, txIndex: t.index, type: ev.type, attrs });
    }
  }
  return out;
}

/** The rounds a block's calls and events touched. */
export function touchedRounds(block: Block, pkg: string): number[] {
  const ids = new Set<number>();
  for (const c of realmCalls(block, pkg)) {
    const id = roundOf(c.msg);
    if (id !== null) ids.add(id);
  }
  for (const e of realmEvents(block, pkg)) {
    const id = e.attrs.id;
    if (id !== undefined && /^\d+$/.test(id)) ids.add(Number(id));
  }
  return [...ids].sort((a, b) => a - b);
}
