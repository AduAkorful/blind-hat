import type { Point, Rng } from "./curve.ts";
import type { Context, Hat } from "./hash.ts";
import { type Secrets, proveOwnership, verifyOwnership } from "./keys.ts";
import type { SigmaProof } from "./sigma.ts";

/** A reveal claims the member's own card in the final hat. The realm checks it at Reveal. */
export interface RevealProof {
  index: number;
  proof: SigmaProof;
}

export const proveReveal = (ctx: Context, hat: Hat, secrets: Secrets, rng?: Rng): RevealProof =>
  proveOwnership("reveal", ctx, hat, secrets, rng);

export const verifyReveal = (ctx: Context, hat: Hat, X: Point, reveal: RevealProof): boolean =>
  verifyOwnership("reveal", ctx, hat, X, reveal.index, reveal.proof);
