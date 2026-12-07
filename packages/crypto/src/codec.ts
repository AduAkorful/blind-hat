import { concatBytes } from "@noble/hashes/utils.js";
import {
  type Point,
  BlindHatCryptoError,
  POINT_BYTES,
  SCALAR_BYTES,
  decodePoint,
  decodeScalar,
  encodePoint,
  encodeScalar,
} from "./curve.ts";
import type { Card, Hat } from "./hash.ts";
import type { JoinProof, LeaveProof, Lock, Unlock } from "./hat.ts";
import type { MixOpening, MixProof } from "./mix.ts";
import { MIX_ROUNDS } from "./mix.ts";
import type { Piece } from "./open.ts";
import type { RevealProof } from "./reveal.ts";
import type { SigmaProof } from "./sigma.ts";

/**
 * Binary formats, version 1. Points are 64 bytes, scalars 32, counts big-endian
 * u32. Every length is checked before any point is read, and decoding fails on
 * leftover bytes. `realms/lib/bhcrypto` reads the hat, key and reveal formats.
 */
export const FORMAT_VERSION = 1;

const u32 = (n: number): Uint8Array => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};

class Reader {
  private at = 0;
  private readonly b: Uint8Array;
  constructor(b: Uint8Array) {
    this.b = b;
  }
  take(n: number): Uint8Array {
    if (n < 0 || this.at + n > this.b.length) throw new BlindHatCryptoError("input too short");
    const out = this.b.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }
  u8(): number {
    return this.take(1)[0]!;
  }
  u32(): number {
    return new DataView(this.take(4).slice().buffer).getUint32(0);
  }
  point(allowIdentity = false): Point {
    return decodePoint(this.take(POINT_BYTES), allowIdentity);
  }
  scalar(): bigint {
    return decodeScalar(this.take(SCALAR_BYTES));
  }
  /** Fails unless exactly `n` more bytes remain, before anything is decoded. */
  expect(n: number): void {
    if (this.b.length - this.at !== n) throw new BlindHatCryptoError("wrong length");
  }
  version(): void {
    if (this.u8() !== FORMAT_VERSION) throw new BlindHatCryptoError("unknown format version");
  }
  end(): void {
    if (this.at !== this.b.length) throw new BlindHatCryptoError("trailing bytes");
  }
}

const sigmaBytes = (p: SigmaProof): Uint8Array => concatBytes(encodeScalar(p.e), ...p.z.map(encodeScalar));

// Single parts, as a flag resubmits them and the realm reads them.
/** `e | z…` */
export const encodeSigma = sigmaBytes;
/** A lock: `c2 | e | z` */
export const encodeLock = (l: Lock): Uint8Array => concatBytes(encodePoint(l.c2), sigmaBytes(l.proof));
/** An unlock: `U | e | z` */
export const encodeUnlock = (u: Unlock): Uint8Array => concatBytes(encodePoint(u.U), sigmaBytes(u.proof));
/** An open piece: `D | E | e | z_y | z_r` */
export const encodePiece = (p: Piece): Uint8Array => concatBytes(encodePoint(p.D), encodePoint(p.E), sigmaBytes(p.proof));
/** One mix round's opening: `0x00 | seed` or `0x01 | σ (u32 each) | δ… | t` */
export const encodeMixOpening = (o: MixOpening): Uint8Array =>
  "seed" in o ? concatBytes(Uint8Array.of(0), o.seed) : concatBytes(Uint8Array.of(1), ...o.sigma.map(u32), ...o.delta.map(encodeScalar), encodeScalar(o.t));
const readSigma = (r: Reader, w: number): SigmaProof => ({ e: r.scalar(), z: Array.from({ length: w }, () => r.scalar()) });

const CARD_BYTES = 3 * POINT_BYTES;

// Hat: version | B | Y | n | n × (c1 | c2 | tag)
export function encodeHat(h: Hat): Uint8Array {
  return concatBytes(
    Uint8Array.of(FORMAT_VERSION),
    encodePoint(h.base),
    encodePoint(h.lockSum),
    u32(h.cards.length),
    ...h.cards.flatMap((c) => [encodePoint(c.c1), encodePoint(c.c2), encodePoint(c.tag)]),
  );
}

/** `c1` may be the identity only in a card that has never been mixed; `Y` only in an empty hat. */
export function decodeHat(b: Uint8Array): Hat {
  const head = 1 + 2 * POINT_BYTES;
  if (b.length < head + 4) throw new BlindHatCryptoError("input too short");
  const n = new DataView(b.buffer, b.byteOffset).getUint32(head);
  if (b.length !== head + 4 + n * CARD_BYTES) throw new BlindHatCryptoError("wrong length");
  const r = new Reader(b);
  r.version();
  const base = r.point();
  const lockSum = r.point(n === 0);
  r.u32();
  const cards: Card[] = Array.from({ length: n }, () => ({ c1: r.point(true), c2: r.point(), tag: r.point() }));
  return { base, lockSum, cards };
}

// Key proof: e | z_x | z_y. Reveal: index | e | z.
export const encodeKeyProof = sigmaBytes;
export function decodeKeyProof(b: Uint8Array): SigmaProof {
  const r = new Reader(b);
  r.expect(3 * SCALAR_BYTES);
  return readSigma(r, 2);
}

export const encodeReveal = (p: RevealProof): Uint8Array => concatBytes(u32(p.index), sigmaBytes(p.proof));
export function decodeReveal(b: Uint8Array): RevealProof {
  const r = new Reader(b);
  r.expect(4 + 2 * SCALAR_BYTES);
  return { index: r.u32(), proof: readSigma(r, 1) };
}

// Mix: rounds | n | rounds × commit | rounds × (0x00 seed | 0x01 σ δ t)
/** `n` is the number of cards the mixed hat has. */
export function encodeMixProof(p: MixProof, n: number): Uint8Array {
  return concatBytes(
    u32(p.commits.length),
    u32(n),
    ...p.commits,
    ...p.openings.map(encodeMixOpening),
  );
}

function readMix(r: Reader, n: number): MixProof {
  const rounds = r.u32();
  if (rounds !== MIX_ROUNDS) throw new BlindHatCryptoError("wrong number of mix rounds");
  const width = r.u32();
  if (width !== n) throw new BlindHatCryptoError("mix proof is for another hat size");
  const commits = Array.from({ length: rounds }, () => r.take(32).slice());
  const openings = Array.from({ length: rounds }, (): MixOpening => {
    const kind = r.u8();
    if (kind === 0) return { seed: r.take(32).slice() };
    if (kind !== 1) throw new BlindHatCryptoError("unknown mix opening");
    const sigma = Array.from({ length: n }, () => r.u32());
    const delta = Array.from({ length: n }, () => r.scalar());
    return { sigma, delta, t: r.scalar() };
  });
  return { commits, openings };
}

/** `n` is the number of cards the mixed hat has. */
export function decodeMixProof(b: Uint8Array, n: number): MixProof {
  const r = new Reader(b);
  const p = readMix(r, n);
  r.end();
  return p;
}

/** A Mix call after a redraw: `version | mix proof`. `n` is the hat's size. */
export const encodeMixCall = (p: MixProof, n: number): Uint8Array => concatBytes(Uint8Array.of(FORMAT_VERSION), encodeMixProof(p, n));
export function decodeMixCall(b: Uint8Array, n: number): MixProof {
  const r = new Reader(b);
  r.version();
  const p = readMix(r, n);
  r.end();
  return p;
}

// Join: version | X | Y | tag | key proof | n | n × (c2 | e | z) | mix proof
export function encodeJoinProof(p: JoinProof): Uint8Array {
  return concatBytes(
    Uint8Array.of(FORMAT_VERSION),
    encodePoint(p.keys.X),
    encodePoint(p.keys.Y),
    encodePoint(p.tag),
    sigmaBytes(p.keyProof),
    u32(p.locks.length),
    ...p.locks.map(encodeLock),
    encodeMixProof(p.mix, p.locks.length + 1),
  );
}

export function decodeJoinProof(b: Uint8Array): JoinProof {
  const r = new Reader(b);
  r.version();
  const keys = { X: r.point(), Y: r.point() };
  const tag = r.point();
  const keyProof = readSigma(r, 2);
  const n = r.u32();
  if (n * (POINT_BYTES + 2 * SCALAR_BYTES) > b.length) throw new BlindHatCryptoError("input too short");
  const locks = Array.from({ length: n }, () => ({ c2: r.point(), proof: readSigma(r, 1) }));
  const mix = readMix(r, n + 1);
  r.end();
  return { keys, tag, keyProof, locks, mix };
}

// Leave: version | index | own proof | n | n × (U | e | z)
export function encodeLeaveProof(p: LeaveProof): Uint8Array {
  return concatBytes(
    Uint8Array.of(FORMAT_VERSION),
    u32(p.index),
    sigmaBytes(p.own),
    u32(p.unlocks.length),
    ...p.unlocks.map(encodeUnlock),
  );
}

export function decodeLeaveProof(b: Uint8Array): LeaveProof {
  const r = new Reader(b);
  r.version();
  const index = r.u32();
  const own = readSigma(r, 1);
  const n = r.u32();
  r.expect(n * (POINT_BYTES + 2 * SCALAR_BYTES));
  const unlocks = Array.from({ length: n }, () => ({ U: r.point(), proof: readSigma(r, 1) }));
  return { index, own, unlocks };
}

// Open: version | n | n × (D | E | e | z_y | z_r)
export function encodePieces(pieces: Piece[]): Uint8Array {
  return concatBytes(
    Uint8Array.of(FORMAT_VERSION),
    u32(pieces.length),
    ...pieces.map(encodePiece),
  );
}

export function decodePieces(b: Uint8Array): Piece[] {
  const r = new Reader(b);
  r.version();
  const n = r.u32();
  r.expect(n * (2 * POINT_BYTES + 3 * SCALAR_BYTES));
  return Array.from({ length: n }, () => ({ D: r.point(), E: r.point(), proof: readSigma(r, 2) }));
}

/** Call arguments carry the bytes as standard base64. Works in browsers and Node. */
export function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
