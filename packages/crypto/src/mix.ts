import { randomBytes } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { type Rng, G, GROUP_ORDER, inv, mod, mul, precomputed } from "./curve.ts";
import { type Context, type Hat, type MixPlan, Transcript, hatHash, planFrom } from "./hash.ts";

/** Cut-and-choose rounds: a cheat survives with chance 2^-80. */
export const MIX_ROUNDS = 80;

/** Re-encrypts every card under the hat's lock sum, permutes them and scales every tag and the base. */
export function applyMix(hat: Hat, plan: MixPlan): Hat {
  const Y = hat.lockSum;
  return {
    base: mul(hat.base, plan.s),
    lockSum: Y,
    cards: plan.perm.map((from, k) => {
      const c = hat.cards[from]!;
      const r = plan.rho[k]!;
      return { c1: c.c1.add(mul(G, r)), c2: c.c2.add(mul(Y, r)), tag: mul(c.tag, plan.s) };
    }),
  };
}

/** A fresh secret mix for `n` cards. */
export function randomPlan(n: number, rng?: Rng): MixPlan {
  return planFrom((rng ?? randomBytes)(32), n);
}

/**
 * One round's opening. Challenge bit 0 reveals the seed of a mix from the input.
 * Bit 1 shows the same hat is a mix of the output: `σ` places each output card,
 * and the verifier only adds `δ_k` and scales by `t`.
 */
export type MixOpening = { seed: Uint8Array } | { sigma: number[]; delta: bigint[]; t: bigint };

export interface MixProof {
  commits: Uint8Array[];
  openings: MixOpening[];
}

export function mixBits(ctx: Context, input: Hat, output: Hat, commits: Uint8Array[]): Uint8Array {
  const t = new Transcript("mix").ctx(ctx).bytes(hatHash(ctx, input)).bytes(hatHash(ctx, output)).u32(commits.length);
  for (const c of commits) t.bytes(c);
  return sha256(t.build());
}

export const bitAt = (bits: Uint8Array, r: number): number => (bits[r >> 3]! >> (r & 7)) & 1;

/**
 * Proves `output = applyMix(input, plan)` without showing the plan. `onRound`
 * hears how many of the MIX_ROUNDS trial mixes are done, for a progress display.
 */
export function proveMix(ctx: Context, input: Hat, output: Hat, plan: MixPlan, rng?: Rng, onRound?: (done: number) => void): MixProof {
  const n = input.cards.length;
  // the lock sum is multiplied about 81·n times, so its table pays for itself
  precomputed(input.lockSum);
  precomputed(output.lockSum);
  const seeds = Array.from({ length: MIX_ROUNDS }, () => (rng ?? randomBytes)(32));
  const plans = seeds.map((s) => planFrom(s, n));
  const commits = plans.map((w, r) => {
    const c = hatHash(ctx, applyMix(input, w));
    onRound?.(r + 1);
    return c;
  });
  const bits = mixBits(ctx, input, output, commits);
  const sInv = inv(plan.s);
  const openings = seeds.map((seed, r): MixOpening => {
    if (!bitAt(bits, r)) return { seed };
    const w = plans[r]!;
    const where = new Array<number>(n);
    w.perm.forEach((from, m) => (where[from] = m));
    const sigma = plan.perm.map((from) => where[from]!);
    return { sigma, delta: sigma.map((m, k) => mod(w.rho[m]! - plan.rho[k]!)), t: mod(w.s * sInv) };
  });
  return { commits, openings };
}

/** The hat a bit-1 opening rebuilds from the output. */
function rebuild(output: Hat, o: { sigma: number[]; delta: bigint[]; t: bigint }): Hat | null {
  const n = output.cards.length;
  if (o.sigma.length !== n || o.delta.length !== n) return null;
  if (o.t <= 0n || o.t >= GROUP_ORDER || o.delta.some((d) => d < 0n || d >= GROUP_ORDER)) return null;
  const cards = new Array<Hat["cards"][number]>(n);
  const Y = output.lockSum;
  for (let k = 0; k < n; k++) {
    const m = o.sigma[k]!;
    if (!Number.isInteger(m) || m < 0 || m >= n || cards[m]) return null;
    const c = output.cards[k]!;
    const d = o.delta[k]!;
    cards[m] = { c1: c.c1.add(mul(G, d)), c2: c.c2.add(mul(Y, d)), tag: mul(c.tag, o.t) };
  }
  return { base: mul(output.base, o.t), lockSum: output.lockSum, cards };
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Checks one round on its own. A flag resubmits one round, and the realm runs
 * the same check in `realms/lib/bhcrypto`.
 */
export function verifyMixRound(ctx: Context, input: Hat, output: Hat, commits: Uint8Array[], r: number, opening: MixOpening): boolean {
  if (commits.length !== MIX_ROUNDS || !Number.isInteger(r) || r < 0 || r >= MIX_ROUNDS) return false;
  if (!sameShape(input, output)) return false;
  const bit = bitAt(mixBits(ctx, input, output, commits), r);
  let rebuilt: Hat | null;
  if ("seed" in opening) {
    if (bit !== 0 || opening.seed.length !== 32) return false;
    rebuilt = applyMix(input, planFrom(opening.seed, input.cards.length));
  } else {
    if (bit !== 1) return false;
    rebuilt = rebuild(output, opening);
  }
  return rebuilt !== null && sameBytes(hatHash(ctx, rebuilt), commits[r]!);
}

function sameShape(input: Hat, output: Hat): boolean {
  return input.cards.length === output.cards.length && input.lockSum.equals(output.lockSum);
}

/** Checks every round. Returns the first failing round, or -1 if the proof holds. */
export function findBadMixRound(ctx: Context, input: Hat, output: Hat, proof: MixProof): number {
  if (proof.commits.length !== MIX_ROUNDS || proof.openings.length !== MIX_ROUNDS) return 0;
  if (!sameShape(input, output) || proof.commits.some((c) => c.length !== 32)) return 0;
  precomputed(input.lockSum);
  precomputed(output.lockSum);
  const bits = mixBits(ctx, input, output, proof.commits);
  for (let r = 0; r < MIX_ROUNDS; r++) {
    const o = proof.openings[r]!;
    let rebuilt: Hat | null;
    if ("seed" in o) rebuilt = bitAt(bits, r) === 0 && o.seed.length === 32 ? applyMix(input, planFrom(o.seed, input.cards.length)) : null;
    else rebuilt = bitAt(bits, r) === 1 ? rebuild(output, o) : null;
    if (!rebuilt || !sameBytes(hatHash(ctx, rebuilt), proof.commits[r]!)) return r;
  }
  return -1;
}

export const verifyMix = (ctx: Context, input: Hat, output: Hat, proof: MixProof): boolean =>
  findBadMixRound(ctx, input, output, proof) === -1;
