import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { type Point, G, GROUP_ORDER, bytesToBig, encodePoint, encodeScalar, mul } from "./curve.ts";

/** Names one round of one deployment. */
export interface RoundRef {
  chainId: string;
  realm: string;
  round: bigint;
}

/**
 * Everything a proof is bound to, so it cannot be replayed in another round,
 * by another caller, or at another step.
 */
export interface Context extends RoundRef {
  /** The address that sends the transaction carrying the proof. */
  caller: string;
  /** How many changes the hat has had: the version this action builds on. */
  step: number;
  /** How many redraws the round has had. */
  redraws: number;
}

export const DOMAIN = "blindhat/v1/";
const NO_INDEX = 0xffffffff;

const u32 = (n: number): Uint8Array => {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new RangeError("not a u32");
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};
const u64 = (n: bigint): Uint8Array => {
  if (n < 0n || n >= 1n << 64n) throw new RangeError("not a u64");
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n);
  return b;
};

/**
 * Builds the bytes that are hashed: a domain tag, then each field prefixed by
 * its length as a big-endian u32. `realms/lib/bhcrypto` builds the same bytes.
 */
export class Transcript {
  private readonly parts: Uint8Array[] = [];

  constructor(kind: string) {
    this.bytes(utf8ToBytes(DOMAIN + kind));
  }

  bytes(b: Uint8Array): this {
    this.parts.push(u32(b.length), b);
    return this;
  }
  str(s: string): this {
    return this.bytes(utf8ToBytes(s));
  }
  u32(n: number): this {
    return this.bytes(u32(n));
  }
  u64(n: bigint): this {
    return this.bytes(u64(n));
  }
  point(p: Point): this {
    return this.bytes(encodePoint(p));
  }
  scalar(s: bigint): this {
    return this.bytes(encodeScalar(s));
  }
  index(k: number | null): this {
    return this.u32(k ?? NO_INDEX);
  }
  ref(r: RoundRef): this {
    return this.str(r.chainId).str(r.realm).u64(r.round);
  }
  ctx(c: Context): this {
    return this.ref(c).str(c.caller).u32(c.step).u32(c.redraws);
  }
  build(): Uint8Array {
    return concatBytes(...this.parts);
  }
}

/**
 * Two SHA-256 calls widened to 512 bits and reduced mod r, so the scalar is
 * uniform. Zero becomes 1, which never happens in practice.
 */
export function hashToScalar(msg: Uint8Array): bigint {
  const wide = concatBytes(sha256(concatBytes(Uint8Array.of(0), msg)), sha256(concatBytes(Uint8Array.of(1), msg)));
  return bytesToBig(wide) % GROUP_ORDER || 1n;
}

/** A member's name point `M`: anyone, including the realm, can compute it. */
export function namePoint(ref: RoundRef, address: string): Point {
  return mul(G, hashToScalar(new Transcript("name").ref(ref).str(address).build()));
}

/** One card: the encrypted name point (`c1`, `c2`) and the owner's tag. */
export interface Card {
  c1: Point;
  c2: Point;
  tag: Point;
}

/** The hat: the tag base `B`, the sum of every member's lock `Y`, and the cards. */
export interface Hat {
  base: Point;
  lockSum: Point;
  cards: Card[];
}

/** The hash the realm stores for a hat. */
export function hatHash(ref: RoundRef, hat: Hat): Uint8Array {
  const t = new Transcript("hat").ref(ref).point(hat.base).point(hat.lockSum).u32(hat.cards.length);
  for (const c of hat.cards) t.point(c.c1).point(c.c2).point(c.tag);
  return sha256(t.build());
}

/**
 * Fisher–Yates driven by SHA-256. `perm[k]` is the input position that lands
 * at output position k. The index is the first 8 bytes mod (i+1); the bias is
 * below 2^-50 for any group that fits in a transaction.
 */
export function permFrom(seed: Uint8Array, n: number): number[] {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const h = sha256(new Transcript("perm").bytes(seed).u32(i).build());
    const j = Number(new DataView(h.buffer, h.byteOffset).getBigUint64(0) % BigInt(i + 1));
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  return p;
}

/** A mix: a permutation, one re-encryption scalar per card, and the tag scale. */
export interface MixPlan {
  perm: number[];
  rho: bigint[];
  s: bigint;
}

/** Expands a 32-byte seed into a mix plan, the same way in the realm. */
export function planFrom(seed: Uint8Array, n: number): MixPlan {
  return {
    perm: permFrom(seed, n),
    rho: Array.from({ length: n }, (_, k) => hashToScalar(new Transcript("rho").bytes(seed).u32(k).build())),
    s: hashToScalar(new Transcript("scale").bytes(seed).build()),
  };
}
