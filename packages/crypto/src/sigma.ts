import { type Point, type Rng, GROUP_ORDER, IDENTITY, mod, mul, randomScalar } from "./curve.ts";
import { type Context, Transcript, hashToScalar } from "./hash.ts";

/**
 * A set of linear relations `publics[j] = Σ_i w_i · bases[j][i]` over secret
 * witnesses `w`. A null base means the witness has no term in that relation.
 * Every Blind Hat proof except the mix proof is one of these.
 */
export interface Statement {
  kind: string;
  ctx: Context;
  index: number | null;
  bases: (Point | null)[][];
  publics: Point[];
}

/** Challenge `e` and one response per witness. */
export interface SigmaProof {
  e: bigint;
  z: bigint[];
}

function witnessCount(st: Statement): number {
  const w = st.bases[0]?.length ?? 0;
  if (st.bases.length !== st.publics.length || st.bases.some((row) => row.length !== w)) {
    throw new RangeError("malformed statement");
  }
  return w;
}

function combine(row: (Point | null)[], scalars: bigint[]): Point {
  let acc = IDENTITY;
  row.forEach((b, i) => {
    if (b) acc = acc.add(mul(b, scalars[i]!));
  });
  return acc;
}

function challenge(st: Statement, commitments: Point[]): bigint {
  const t = new Transcript(st.kind).ctx(st.ctx).index(st.index).u32(st.bases.length).u32(st.bases[0]?.length ?? 0);
  st.bases.forEach((row, j) => {
    for (const b of row) t.point(b ?? IDENTITY);
    t.point(st.publics[j]!).point(commitments[j]!);
  });
  return hashToScalar(t.build());
}

export function proveSigma(st: Statement, witness: bigint[], rng?: Rng): SigmaProof {
  if (witness.length !== witnessCount(st)) throw new RangeError("wrong witness count");
  const a = witness.map(() => randomScalar(rng));
  const e = challenge(st, st.bases.map((row) => combine(row, a)));
  return { e, z: a.map((ai, i) => mod(ai + e * witness[i]!)) };
}

/** Recomputes each commitment as `Σ z_i·B_ji − e·P_j` and the challenge from them. */
export function verifySigma(st: Statement, proof: SigmaProof): boolean {
  const w = witnessCount(st);
  if (proof.z.length !== w) return false;
  if (proof.e >= GROUP_ORDER || proof.z.some((z) => z < 0n || z >= GROUP_ORDER) || proof.e < 0n) return false;
  const commitments = st.bases.map((row, j) => combine(row, proof.z).add(mul(st.publics[j]!, proof.e).negate()));
  return challenge(st, commitments) === proof.e;
}
