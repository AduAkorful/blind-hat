import { type Point, type Rng, G, IDENTITY, mul, randomScalar } from "./curve.ts";
import { type Context, type Hat, type RoundRef, namePoint } from "./hash.ts";
import { type Secrets, findOwnCard } from "./keys.ts";
import { type SigmaProof, type Statement, proveSigma, verifySigma } from "./sigma.ts";

/**
 * One member's piece for card k: `D = r·B`, `E = r·T − y·c1`, where `T` is the
 * tag on card k−1. With every member's piece added, only the holder of card
 * k−1 can read card k.
 */
export interface Piece {
  D: Point;
  E: Point;
  proof: SigmaProof;
}

const prevTag = (hat: Hat, k: number): Point => hat.cards[(k - 1 + hat.cards.length) % hat.cards.length]!.tag;

const pieceStatement = (ctx: Context, hat: Hat, Y: Point, k: number, D: Point, E: Point): Statement => ({
  kind: "open",
  ctx,
  index: k,
  bases: [
    [G, null],
    [null, hat.base],
    [hat.cards[k]!.c1.negate(), prevTag(hat, k)],
  ],
  publics: [Y, D, E],
});

/** A member's pieces for every card of the final hat. */
export function openPieces(ctx: Context, hat: Hat, secrets: Secrets, rng?: Rng): Piece[] {
  const Y = mul(G, secrets.y);
  return hat.cards.map((c, k) => {
    const r = randomScalar(rng);
    const D = mul(hat.base, r);
    const E = mul(prevTag(hat, k), r).add(mul(c.c1, secrets.y).negate());
    return { D, E, proof: proveSigma(pieceStatement(ctx, hat, Y, k, D, E), [secrets.y, r], rng) };
  });
}

export function verifyPiece(ctx: Context, hat: Hat, Y: Point, k: number, piece: Piece): boolean {
  if (!Number.isInteger(k) || k < 0 || k >= hat.cards.length) return false;
  return verifySigma(pieceStatement(ctx, hat, Y, k, piece.D, piece.E), piece.proof);
}

/** Checks one member's pieces. Returns the first failing card, or -1. */
export function findBadPiece(ctx: Context, hat: Hat, Y: Point, pieces: Piece[]): number {
  if (pieces.length !== hat.cards.length) return 0;
  return pieces.findIndex((p, k) => !verifyPiece(ctx, hat, Y, k, p));
}

/**
 * Reads the member's recipient: find their own card, take the next one, add
 * every member's piece for it and decrypt with `x`. `pieces` holds every
 * member's pieces; check them first. Returns the recipient's address, or null.
 */
export function readRecipient(ref: RoundRef, hat: Hat, secrets: Secrets, pieces: Piece[][], addresses: string[]): string | null {
  const own = findOwnCard(hat, secrets.x);
  if (own < 0) return null;
  const k = (own + 1) % hat.cards.length;
  let D = IDENTITY;
  let C = hat.cards[k]!.c2;
  for (const member of pieces) {
    const p = member[k];
    if (!p) return null;
    D = D.add(p.D);
    C = C.add(p.E);
  }
  const M = C.add(mul(D, secrets.x).negate());
  return addresses.find((a) => namePoint(ref, a).equals(M)) ?? null;
}
