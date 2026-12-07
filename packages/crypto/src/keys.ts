import { type Point, type Rng, G, mul, randomScalar } from "./curve.ts";
import type { Context, Hat } from "./hash.ts";
import { type SigmaProof, type Statement, proveSigma, verifySigma } from "./sigma.ts";

/** A member's two secrets: `x` for reading, `y` for locking. They never leave the browser. */
export interface Secrets {
  x: bigint;
  y: bigint;
}

/** A member's public keys: `X = xG` and `Y = yG`. */
export interface PublicKeys {
  X: Point;
  Y: Point;
}

export function newSecrets(rng?: Rng): Secrets {
  return { x: randomScalar(rng), y: randomScalar(rng) };
}

export function publicKeys(s: Secrets): PublicKeys {
  return { X: mul(G, s.x), Y: mul(G, s.y) };
}

const keyStatement = (ctx: Context, keys: PublicKeys, base: Point, tag: Point): Statement => ({
  kind: "key",
  ctx,
  index: null,
  bases: [
    [G, null],
    [base, null],
    [null, G],
  ],
  publics: [keys.X, tag, keys.Y],
});

/**
 * The key proof sent with Join: the member knows `x` and `y`, and their new
 * card's tag is `x·B` for the hat's current base `B`. The realm checks it.
 */
export function proveKeys(ctx: Context, secrets: Secrets, base: Point, rng?: Rng): { keys: PublicKeys; tag: Point; proof: SigmaProof } {
  const keys = publicKeys(secrets);
  const tag = mul(base, secrets.x);
  return { keys, tag, proof: proveSigma(keyStatement(ctx, keys, base, tag), [secrets.x, secrets.y], rng) };
}

export function verifyKeys(ctx: Context, keys: PublicKeys, base: Point, tag: Point, proof: SigmaProof): boolean {
  return verifySigma(keyStatement(ctx, keys, base, tag), proof);
}

/** `kind` is "reveal" (checked by the realm at Reveal) or "own" (inside a leave proof). */
export type OwnershipKind = "reveal" | "own";

const ownStatement = (kind: OwnershipKind, ctx: Context, X: Point, hat: Hat, index: number): Statement => ({
  kind,
  ctx,
  index,
  bases: [[G], [hat.base]],
  publics: [X, hat.cards[index]!.tag],
});

/** Finds the member's own card: the one whose tag is `x·B`. */
export function findOwnCard(hat: Hat, x: bigint): number {
  const mine = mul(hat.base, x);
  return hat.cards.findIndex((c) => c.tag.equals(mine));
}

/** Proves card `index` is the member's: the same `x` is behind `X` and its tag. */
export function proveOwnership(kind: OwnershipKind, ctx: Context, hat: Hat, secrets: Secrets, rng?: Rng): { index: number; proof: SigmaProof } {
  const index = findOwnCard(hat, secrets.x);
  if (index < 0) throw new RangeError("no card of yours in this hat");
  return { index, proof: proveSigma(ownStatement(kind, ctx, mul(G, secrets.x), hat, index), [secrets.x], rng) };
}

export function verifyOwnership(kind: OwnershipKind, ctx: Context, hat: Hat, X: Point, index: number, proof: SigmaProof): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= hat.cards.length) return false;
  return verifySigma(ownStatement(kind, ctx, X, hat, index), proof);
}
