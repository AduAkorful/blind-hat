import { type Point, type Rng, G, IDENTITY, mul } from "./curve.ts";
import { type Card, type Context, type Hat, namePoint } from "./hash.ts";
import { type PublicKeys, type Secrets, proveKeys, proveOwnership, verifyKeys, verifyOwnership } from "./keys.ts";
import { type MixProof, applyMix, findBadMixRound, proveMix, randomPlan } from "./mix.ts";
import { type SigmaProof, type Statement, proveSigma, verifySigma } from "./sigma.ts";

/** The hat before anyone registers. */
export const emptyHat = (): Hat => ({ base: G, lockSum: IDENTITY, cards: [] });

/** The same relation for a lock (`c2' − c2 = y·c1`) and an unlock (`U = y·c1`); the kind tells them apart. */
const lockStatement = (kind: "lock" | "unlock", ctx: Context, Y: Point, k: number, c1: Point, added: Point): Statement => ({
  kind,
  ctx,
  index: k,
  bases: [[G], [c1]],
  publics: [Y, added],
});

/** A locked card's new `c2`, with the proof that only `y·c1` was added. */
export interface Lock {
  c2: Point;
  proof: SigmaProof;
}

export function verifyLock(ctx: Context, Y: Point, k: number, before: Card, lock: Lock): boolean {
  return verifySigma(lockStatement("lock", ctx, Y, k, before.c1, lock.c2.add(before.c2.negate())), lock.proof);
}

/** What a registration sends besides the new hat. */
export interface JoinProof {
  keys: PublicKeys;
  /** The new card's tag, `x·B` for the old hat's base. */
  tag: Point;
  keyProof: SigmaProof;
  locks: Lock[];
  mix: MixProof;
}

/** The hat with every old card locked and the joiner's card added, before mixing. */
function joinInput(ctx: Context, before: Hat, address: string, keys: PublicKeys, tag: Point, lockedC2: Point[]): Hat {
  return {
    base: before.base,
    lockSum: before.lockSum.add(keys.Y),
    cards: [
      ...before.cards.map((c, k) => ({ c1: c.c1, c2: lockedC2[k]!, tag: c.tag })),
      { c1: IDENTITY, c2: namePoint(ctx, address), tag },
    ],
  };
}

/**
 * Registering: lock every card, add your own as `(0, M, x·B)`, and mix. Returns
 * the new hat and everything needed to check it.
 */
export function join(ctx: Context, before: Hat, address: string, secrets: Secrets, rng?: Rng, onRound?: (done: number) => void): { hat: Hat; proof: JoinProof } {
  const { keys, tag, proof: keyProof } = proveKeys(ctx, secrets, before.base, rng);
  const locks = before.cards.map((c, k): Lock => {
    const added = mul(c.c1, secrets.y);
    return { c2: c.c2.add(added), proof: proveSigma(lockStatement("lock", ctx, keys.Y, k, c.c1, added), [secrets.y], rng) };
  });
  const input = joinInput(ctx, before, address, keys, tag, locks.map((l) => l.c2));
  const plan = randomPlan(input.cards.length, rng);
  const hat = applyMix(input, plan);
  return { hat, proof: { keys, tag, keyProof, locks, mix: proveMix(ctx, input, hat, plan, rng, onRound) } };
}

/** Where a check failed: the part a flag points at. */
export type Fault = { part: "shape" } | { part: "key" } | { part: "lock"; index: number } | { part: "mix"; round: number } | { part: "own" } | { part: "unlock"; index: number };

/** Checks a registration completely. Returns null if it holds, or the first failing part. */
export function checkJoin(ctx: Context, before: Hat, address: string, proof: JoinProof, after: Hat): Fault | null {
  if (proof.locks.length !== before.cards.length || after.cards.length !== before.cards.length + 1) return { part: "shape" };
  if (!verifyKeys(ctx, proof.keys, before.base, proof.tag, proof.keyProof)) return { part: "key" };
  for (let k = 0; k < before.cards.length; k++) {
    if (!verifyLock(ctx, proof.keys.Y, k, before.cards[k]!, proof.locks[k]!)) return { part: "lock", index: k };
  }
  const input = joinInput(ctx, before, address, proof.keys, proof.tag, proof.locks.map((l) => l.c2));
  const round = findBadMixRound(ctx, input, after, proof.mix);
  return round === -1 ? null : { part: "mix", round };
}

/** The joiner's input to the mix, which a flag on a lock or a mix round needs. */
export const joinMixInput = (ctx: Context, before: Hat, address: string, proof: JoinProof): Hat =>
  joinInput(ctx, before, address, proof.keys, proof.tag, proof.locks.map((l) => l.c2));

/** A mix with no new card, after a redraw. */
export function mixAgain(ctx: Context, before: Hat, rng?: Rng, onRound?: (done: number) => void): { hat: Hat; proof: MixProof } {
  const plan = randomPlan(before.cards.length, rng);
  const hat = applyMix(before, plan);
  return { hat, proof: proveMix(ctx, before, hat, plan, rng, onRound) };
}

/** One unlock piece: `U = y·c1` for one card. */
export interface Unlock {
  U: Point;
  proof: SigmaProof;
}

/** What leaving sends: which card is yours, and your lock lifted from every card. */
export interface LeaveProof {
  index: number;
  own: SigmaProof;
  unlocks: Unlock[];
}

export function leave(ctx: Context, before: Hat, secrets: Secrets, rng?: Rng): { hat: Hat; proof: LeaveProof } {
  const { index, proof: own } = proveOwnership("own", ctx, before, secrets, rng);
  const Y = mul(G, secrets.y);
  const unlocks = before.cards.map((c, k): Unlock => {
    const U = mul(c.c1, secrets.y);
    return { U, proof: proveSigma(lockStatement("unlock", ctx, Y, k, c.c1, U), [secrets.y], rng) };
  });
  const proof = { index, own, unlocks };
  return { hat: applyLeave(before, Y, proof), proof };
}

/** The hat after a leave: every card unlocked by `U`, the leaver's card removed, `Y` lowered. */
export function applyLeave(before: Hat, Y: Point, proof: LeaveProof): Hat {
  return {
    base: before.base,
    lockSum: before.lockSum.add(Y.negate()),
    cards: before.cards
      .map((c, k) => ({ ...c, c2: c.c2.add(proof.unlocks[k]!.U.negate()) }))
      .filter((_, k) => k !== proof.index),
  };
}

export function verifyUnlock(ctx: Context, Y: Point, k: number, card: Card, unlock: Unlock): boolean {
  return verifySigma(lockStatement("unlock", ctx, Y, k, card.c1, unlock.U), unlock.proof);
}

/** Checks a leave. Returns null if it holds, or the first failing part. */
export function checkLeave(ctx: Context, before: Hat, keys: PublicKeys, proof: LeaveProof): Fault | null {
  if (proof.unlocks.length !== before.cards.length) return { part: "shape" };
  if (!verifyOwnership("own", ctx, before, keys.X, proof.index, proof.own)) return { part: "own" };
  for (let k = 0; k < before.cards.length; k++) {
    if (!verifyUnlock(ctx, keys.Y, k, before.cards[k]!, proof.unlocks[k]!)) return { part: "unlock", index: k };
  }
  return null;
}
