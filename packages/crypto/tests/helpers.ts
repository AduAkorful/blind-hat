import { sha256 } from "@noble/hashes/sha2.js";
import { G, IDENTITY, type Hat, type Rng, type Secrets, applyMix, emptyHat, findOwnCard, namePoint, newSecrets, randomPlan, randomScalar } from "../src/index.ts";
import { mul } from "../src/curve.ts";
import type { Context, RoundRef } from "../src/hash.ts";

export const REF: RoundRef = { chainId: "dev", realm: "gno.land/r/g1test/blindhat/v1", round: 7n };
export const ctxFor = (caller: string, step: number, redraws = 0, ref: RoundRef = REF): Context => ({ ...ref, caller, step, redraws });
export const addresses = (n: number): string[] => Array.from({ length: n }, (_, i) => `g1member${i}`);

/** A deterministic byte source, so failures can be replayed. */
export function seededRng(seed: string): Rng {
  let counter = 0;
  let pool = new Uint8Array(0);
  return (length: number) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      if (pool.length === 0) pool = sha256(new TextEncoder().encode(`${seed}/${counter++}`));
      out[i] = pool[0]!;
      pool = pool.subarray(1);
    }
    return out;
  };
}

/** Registration and opening with the same algebra and no proofs, for fairness runs. */
export function quickDraw(ref: RoundRef, members: string[], secrets: Secrets[]): Hat {
  let hat = emptyHat();
  members.forEach((address, i) => {
    const s = secrets[i]!;
    const Y = hat.lockSum.add(mul(G, s.y));
    const cards = [
      ...hat.cards.map((c) => ({ ...c, c2: c.c2.add(mul(c.c1, s.y)) })),
      { c1: IDENTITY, c2: namePoint(ref, address), tag: mul(hat.base, s.x) },
    ];
    hat = applyMix({ base: hat.base, lockSum: Y, cards }, randomPlan(cards.length));
  });
  return hat;
}

export function quickRead(ref: RoundRef, hat: Hat, members: string[], secrets: Secrets[]): string[] {
  const n = hat.cards.length;
  const pieces = secrets.map((s) =>
    hat.cards.map((c, k) => {
      const r = randomScalar();
      const T = hat.cards[(k - 1 + n) % n]!.tag;
      return { D: mul(hat.base, r), E: mul(T, r).add(mul(c.c1, s.y).negate()) };
    }),
  );
  return secrets.map((s) => {
    const k = (findOwnCard(hat, s.x) + 1) % n;
    let D = IDENTITY;
    let C = hat.cards[k]!.c2;
    for (const p of pieces) {
      D = D.add(p[k]!.D);
      C = C.add(p[k]!.E);
    }
    const M = C.add(mul(D, s.x).negate());
    return members.find((a) => namePoint(ref, a).equals(M)) ?? "";
  });
}

export const secretsFor = (n: number, rng?: Rng): Secrets[] => Array.from({ length: n }, () => newSecrets(rng));
