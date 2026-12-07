import { bn254 } from "@noble/curves/bn254.js";
import { randomBytes } from "@noble/hashes/utils.js";

const G1 = bn254.G1.Point;

/** A BN254 G1 point. */
export type Point = typeof G1.BASE;

/** A source of random bytes. Tests and vectors pass a seeded one. */
export type Rng = (length: number) => Uint8Array;

/** Thrown when bytes or values do not follow the Blind Hat formats. */
export class BlindHatCryptoError extends Error {
  override name = "BlindHatCryptoError";
}

/** The base field modulus p. */
export const FIELD_ORDER: bigint = G1.Fp.ORDER;
/** The group order r: scalars live modulo r. */
export const GROUP_ORDER: bigint = G1.Fn.ORDER;
/** The generator, with a precomputed table for fast multiplication. */
export const G: Point = G1.BASE;
G.precompute(8, false);
/** The identity, written as 64 zero bytes on the wire (EIP-196). */
export const IDENTITY: Point = G1.ZERO;

export const POINT_BYTES = 64;
export const SCALAR_BYTES = 32;

export const mod = (a: bigint): bigint => ((a % GROUP_ORDER) + GROUP_ORDER) % GROUP_ORDER;
export const inv = (a: bigint): bigint => G1.Fn.inv(mod(a));

export const isIdentity = (p: Point): boolean => p.equals(IDENTITY);

/** `s·P`, defined for every scalar and for the identity. */
export function mul(p: Point, s: bigint): Point {
  const k = mod(s);
  if (k === 0n || isIdentity(p)) return IDENTITY;
  return p.multiply(k);
}

/**
 * Caches a multiplication table for a point used many times, such as the lock
 * sum during a mix. The cache lives with the point object.
 */
const tables = new WeakSet<Point>();
export function precomputed(p: Point): Point {
  if (!tables.has(p) && !isIdentity(p)) {
    p.precompute(8, false);
    tables.add(p);
  }
  return p;
}

/** A uniform scalar in [1, r). */
export function randomScalar(rng: Rng = randomBytes): bigint {
  for (;;) {
    const s = mod(bytesToBig(rng(64)));
    if (s !== 0n) return s;
  }
}

export function bytesToBig(b: Uint8Array): bigint {
  let v = 0n;
  for (const x of b) v = (v << 8n) | BigInt(x);
  return v;
}

export function bigToBytes(v: bigint, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  if (v !== 0n) throw new BlindHatCryptoError("value does not fit");
  return out;
}

/** `x|y`, 32 bytes each, big-endian; the identity is 64 zero bytes. */
export function encodePoint(p: Point): Uint8Array {
  const out = new Uint8Array(POINT_BYTES);
  if (isIdentity(p)) return out;
  const { x, y } = p.toAffine();
  out.set(bigToBytes(x, 32), 0);
  out.set(bigToBytes(y, 32), 32);
  return out;
}

/**
 * Reads a point, rejecting wrong lengths, unreduced coordinates and points off
 * the curve. The identity is accepted only when `allowIdentity` is set, because
 * the protocol uses it in one place: a new card's `c1`.
 */
export function decodePoint(b: Uint8Array, allowIdentity = false): Point {
  if (b.length !== POINT_BYTES) throw new BlindHatCryptoError("point must be 64 bytes");
  const x = bytesToBig(b.subarray(0, 32));
  const y = bytesToBig(b.subarray(32));
  if (x >= FIELD_ORDER || y >= FIELD_ORDER) throw new BlindHatCryptoError("point coordinate not reduced");
  if (x === 0n && y === 0n) {
    if (!allowIdentity) throw new BlindHatCryptoError("identity point not allowed here");
    return IDENTITY;
  }
  const p = G1.fromAffine({ x, y });
  try {
    p.assertValidity();
  } catch {
    throw new BlindHatCryptoError("point not on the curve");
  }
  return p;
}

export const encodeScalar = (s: bigint): Uint8Array => bigToBytes(mod(s), SCALAR_BYTES);

/** Reads a scalar, which must be below r. */
export function decodeScalar(b: Uint8Array): bigint {
  if (b.length !== SCALAR_BYTES) throw new BlindHatCryptoError("scalar must be 32 bytes");
  const s = bytesToBig(b);
  if (s >= GROUP_ORDER) throw new BlindHatCryptoError("scalar not below the group order");
  return s;
}
