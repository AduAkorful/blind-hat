// The checker that the command, the service and the app's "check it myself"
// share. It is pure: it takes the bytes the transactions carried and returns
// what fails, as the exact Flag or FlagOpen call that makes the realm uphold
// it. Fetching those bytes is the caller's job.
import {
  type Context,
  type Hat,
  type JoinProof,
  type LeaveProof,
  type Piece,
  type Point,
  type RoundRef,
  Transcript,
  applyLeave,
  checkJoin,
  decodeHat,
  decodeJoinProof,
  decodeLeaveProof,
  decodeMixCall,
  decodePieces,
  decodePoint,
  decodeScalar,
  emptyHat,
  encodeHat,
  findBadMixRound,
  findBadPiece,
  verifyUnlock,
} from "@blind-hat/crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import type { ChangeView, FlagPart } from "./realm.ts";

const POINT = 64;
const SCALAR = 32;
const HAT_HEAD = 1 + 2 * POINT + 4;
const CARD = 3 * POINT;

/** What a check found. */
export type Finding =
  /** Flag(id, step, part, k, before, proof, after) will be upheld. */
  | { kind: "flag"; part: FlagPart; k: number; why: string }
  /** FlagOpen(id, who, k, pieces) will be upheld. */
  | { kind: "flagOpen"; k: number; why: string }
  /**
   * Something is wrong that no flag can prove. The realm checks these parts
   * when the call lands, so this means the checker or the realm has a bug.
   */
  | { kind: "unflaggable"; why: string };

/** The hash the realm stores for a hat, computed from its bytes as the realm does, so it works on malformed hats too. */
export function hatHashBytes(ref: RoundRef, b: Uint8Array): string {
  if (b.length < HAT_HEAD) throw new Error("hat too short");
  const n = new DataView(b.buffer, b.byteOffset).getUint32(HAT_HEAD - 4);
  if (b.length !== HAT_HEAD + n * CARD) throw new Error("hat has the wrong length");
  const t = new Transcript("hat").ref(ref).bytes(b.subarray(1, 65)).bytes(b.subarray(65, 129)).bytes(b.subarray(HAT_HEAD - 4, HAT_HEAD));
  for (let at = HAT_HEAD; at < b.length; at += POINT) t.bytes(b.subarray(at, at + POINT));
  return bytesToHex(sha256(t.build()));
}

/** The hat a round starts with. */
export const emptyHatBytes = (): Uint8Array => encodeHat(emptyHat());

/**
 * Hat bytes by the hash the realm stores. A change records only the hashes of
 * the hats before and after it; the bytes come from the transactions.
 */
export class HatBook {
  private readonly hats = new Map<string, Uint8Array>();
  readonly ref: RoundRef;
  constructor(ref: RoundRef) {
    this.ref = ref;
    this.add(emptyHatBytes());
  }
  /** Adds a hat and returns its hash, or null for bytes too malformed to hash. */
  add(b: Uint8Array): string | null {
    let h: string;
    try {
      h = hatHashBytes(this.ref, b);
    } catch {
      return null;
    }
    this.hats.set(h, b);
    return h;
  }
  get(hash: string): Uint8Array | undefined {
    return this.hats.get(hash);
  }
  get size(): number {
    return this.hats.size;
  }
}

/** The context a change's proofs are bound to, as the realm's ctxAt builds it. */
export const changeContext = (ref: RoundRef, c: Pick<ChangeView, "who" | "step" | "redraws">): Context => ({
  ...ref,
  caller: c.who,
  step: c.step,
  redraws: c.redraws,
});

const tryDecode = <T>(f: () => T): T | null => {
  try {
    return f();
  } catch {
    return null;
  }
};

/**
 * The first of n fixed-size items, starting at `from`, whose points or scalars
 * do not decode. The realm decodes one item at a time, so such an item fails
 * its own check there.
 */
function firstUndecodable(b: Uint8Array, from: number, n: number, points: number, scalars: number): number {
  const size = points * POINT + scalars * SCALAR;
  for (let k = 0; k < n; k++) {
    const at = from + k * size;
    if (at + size > b.length) return k;
    const ok = tryDecode(() => {
      for (let i = 0; i < points; i++) decodePoint(b.subarray(at + i * POINT, at + (i + 1) * POINT));
      for (let i = 0; i < scalars; i++) decodeScalar(b.subarray(at + points * POINT + i * SCALAR, at + points * POINT + (i + 1) * SCALAR));
      return true;
    });
    if (!ok) return k;
  }
  return -1;
}

const u32At = (b: Uint8Array, at: number): number => (at + 4 <= b.length ? new DataView(b.buffer, b.byteOffset).getUint32(at) : -1);

const flag = (part: FlagPart, k: number, why: string): Finding => ({ kind: "flag", part, k, why });
const unflaggable = (why: string): Finding => ({ kind: "unflaggable", why });

/**
 * Checks one change to the hat. `before`, `proof` and `after` are the bytes the
 * transactions carried, matched to the change's hashes by the caller. `leaverY`
 * is the leaver's lock key, for a leave. Returns null when everything holds.
 */
export function checkChange(ref: RoundRef, c: ChangeView, before: Uint8Array, proof: Uint8Array, after: Uint8Array, leaverY?: Uint8Array): Finding | null {
  const out = tryDecode(() => decodeHat(after));
  if (!out) return flag("hat", 0, "the hat it made does not decode");
  const prev = tryDecode(() => decodeHat(before));
  if (!prev) return unflaggable("the hat it built on does not decode; flag the change that made that one");
  const ctx = changeContext(ref, c);
  switch (c.kind) {
    case "join":
      return checkJoinChange(ctx, prev, proof, out);
    case "mix":
      return checkMixChange(ctx, prev, proof, out);
    case "leave":
      if (!leaverY) throw new Error("a leave needs the leaver's key");
      return checkLeaveChange(ctx, prev, proof, out, after, leaverY);
  }
}

function checkJoinChange(ctx: Context, before: Hat, proofBytes: Uint8Array, after: Hat): Finding | null {
  const p: JoinProof | null = tryDecode(() => decodeJoinProof(proofBytes));
  if (!p) {
    // version | X | Y | tag | key proof (e, z_x, z_y) | n | n × (c2 | e | z) | mix
    const from = 1 + 3 * POINT + 3 * SCALAR + 4;
    const k = firstUndecodable(proofBytes, from, before.cards.length, 1, 2);
    if (k >= 0) return flag("lock", k, `lock ${k} does not decode`);
    return unflaggable("the registration proof does not decode");
  }
  const fault = checkJoin(ctx, before, ctx.caller, p, after);
  if (!fault) return null;
  switch (fault.part) {
    case "lock":
      return flag("lock", fault.index, `lock ${fault.index} does not hold`);
    case "mix":
      return flag("mix", fault.round, `mix round ${fault.round} does not hold`);
    default:
      return unflaggable(`the registration's ${fault.part} part fails, which the realm checks itself`);
  }
}

function checkMixChange(ctx: Context, before: Hat, proofBytes: Uint8Array, after: Hat): Finding | null {
  const p = tryDecode(() => decodeMixCall(proofBytes, before.cards.length));
  if (!p) return unflaggable("the mix proof does not decode");
  const round = findBadMixRound(ctx, before, after, p);
  return round === -1 ? null : flag("mix", round, `mix round ${round} does not hold`);
}

function checkLeaveChange(ctx: Context, before: Hat, proofBytes: Uint8Array, after: Hat, afterBytes: Uint8Array, leaverY: Uint8Array): Finding | null {
  const p: LeaveProof | null = tryDecode(() => decodeLeaveProof(proofBytes));
  if (!p) {
    // version | index | own (e, z) | n | n × (U | e | z)
    const k = firstUndecodable(proofBytes, 1 + 4 + 2 * SCALAR + 4, before.cards.length, 1, 2);
    if (k >= 0) return flag("unlock", k, `unlock ${k} does not decode`);
    return unflaggable("the leave proof does not decode");
  }
  if (p.unlocks.length !== before.cards.length || p.index >= before.cards.length) {
    return unflaggable("the leave has the wrong shape, which the realm checks itself");
  }
  // Ownership was checked by the realm when the leave landed; the unlocks were not.
  const Y: Point = decodePoint(leaverY);
  for (let k = 0; k < before.cards.length; k++) {
    if (!verifyUnlock(ctx, Y, k, before.cards[k]!, p.unlocks[k]!)) return flag("unlock", k, `unlock ${k} does not hold`);
  }
  const want = applyLeave(before, Y, p);
  for (let at = 0; at < want.cards.length; at++) {
    const w = want.cards[at]!;
    const g = after.cards[at]!;
    if (!w.c1.equals(g.c1) || !w.c2.equals(g.c2) || !w.tag.equals(g.tag)) {
      const k = at < p.index ? at : at + 1;
      return flag("unlock", k, `card ${k} did not come out unlocked by its unlock`);
    }
  }
  if (bytesToHex(afterBytes.subarray(1, 65)) !== bytesToHex(encodeHatBase(before))) return unflaggable("the leave changed the hat's base");
  return null;
}

const encodeHatBase = (h: Hat): Uint8Array => encodeHat({ ...h, cards: [] }).subarray(1, 65);

/**
 * Checks a member's Open: every piece against the final hat. The realm checks
 * pieces at the round's current step and redraw count.
 */
export function checkOpen(ref: RoundRef, round: { step: number; redraws: number }, hatBytes: Uint8Array, who: string, y: Uint8Array, pieces: Uint8Array): Finding | null {
  const hat = decodeHat(hatBytes);
  const ctx: Context = { ...ref, caller: who, step: round.step, redraws: round.redraws };
  const ps: Piece[] | null = tryDecode(() => decodePieces(pieces));
  if (!ps) {
    const n = u32At(pieces, 1);
    if (n !== hat.cards.length) return unflaggable("the pieces have the wrong count, which the realm checks itself");
    const k = firstUndecodable(pieces, 5, n, 2, 3);
    return k >= 0 ? { kind: "flagOpen", k, why: `piece ${k} does not decode` } : unflaggable("the pieces do not decode");
  }
  if (ps.length !== hat.cards.length) return unflaggable("the pieces have the wrong count, which the realm checks itself");
  const k = findBadPiece(ctx, hat, decodePoint(y), ps);
  return k === -1 ? null : { kind: "flagOpen", k, why: `piece ${k} does not hold` };
}

/** The realm's hex hashes and keys as bytes. */
export const fromHex = (h: string): Uint8Array => hexToBytes(h);
