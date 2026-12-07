import { describe, expect, it } from "vitest";
import {
  BlindHatCryptoError,
  FIELD_ORDER,
  G,
  GROUP_ORDER,
  IDENTITY,
  decodeHat,
  decodeKeyProof,
  decodeMixProof,
  decodePoint,
  decodeReveal,
  decodeScalar,
  encodeHat,
  encodePoint,
  encodeScalar,
  fromBase64,
  hashToScalar,
  namePoint,
  permFrom,
  randomScalar,
  toBase64,
} from "../src/index.ts";
import { bigToBytes, mul } from "../src/curve.ts";
import { REF } from "./helpers.ts";

const rawPoint = (x: bigint, y: bigint) => new Uint8Array([...bigToBytes(x, 32), ...bigToBytes(y, 32)]);

describe("points", () => {
  it("round-trip through 64 bytes", () => {
    for (let i = 0; i < 5; i++) {
      const p = mul(G, randomScalar());
      expect(decodePoint(encodePoint(p)).equals(p)).toBe(true);
    }
  });

  it("encode the generator as (1, 2), as in EIP-196", () => {
    expect(encodePoint(G)).toEqual(rawPoint(1n, 2n));
  });

  it("write the identity as zeros and accept it only where allowed", () => {
    expect(encodePoint(IDENTITY)).toEqual(new Uint8Array(64));
    expect(() => decodePoint(new Uint8Array(64))).toThrow(BlindHatCryptoError);
    expect(decodePoint(new Uint8Array(64), true).equals(IDENTITY)).toBe(true);
  });

  it("reject points off the curve, unreduced coordinates and wrong lengths", () => {
    expect(() => decodePoint(rawPoint(1n, 3n))).toThrow(/not on the curve/);
    expect(() => decodePoint(rawPoint(1n + FIELD_ORDER, 2n))).toThrow(/not reduced/);
    expect(() => decodePoint(rawPoint(1n, 2n + FIELD_ORDER))).toThrow(/not reduced/);
    expect(() => decodePoint(new Uint8Array(63))).toThrow(/64 bytes/);
  });
});

describe("scalars", () => {
  it("must be below the group order", () => {
    expect(decodeScalar(encodeScalar(GROUP_ORDER - 1n))).toBe(GROUP_ORDER - 1n);
    expect(() => decodeScalar(bigToBytes(GROUP_ORDER, 32))).toThrow(/group order/);
    expect(() => decodeScalar(new Uint8Array(31))).toThrow(/32 bytes/);
  });

  it("hash to a reduced, deterministic value", () => {
    const a = hashToScalar(new Uint8Array([1, 2, 3]));
    expect(a).toBe(hashToScalar(new Uint8Array([1, 2, 3])));
    expect(a).not.toBe(hashToScalar(new Uint8Array([1, 2, 4])));
    expect(a > 0n && a < GROUP_ORDER).toBe(true);
  });
});

describe("names and permutations", () => {
  it("give each address and round its own name point", () => {
    const a = namePoint(REF, "g1alice");
    expect(a.equals(namePoint(REF, "g1alice"))).toBe(true);
    expect(a.equals(namePoint(REF, "g1bob"))).toBe(false);
    expect(a.equals(namePoint({ ...REF, round: REF.round + 1n }, "g1alice"))).toBe(false);
  });

  it("expand a seed into a permutation, the same way every time", () => {
    const seed = new Uint8Array(32).fill(9);
    const p = permFrom(seed, 30);
    expect([...p].sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, i) => i));
    expect(permFrom(seed, 30)).toEqual(p);
    expect(permFrom(new Uint8Array(32).fill(8), 30)).not.toEqual(p);
  });
});

describe("wire formats", () => {
  it("round-trip a hat with a never-mixed card", () => {
    const hat = { base: G, lockSum: mul(G, 5n), cards: [{ c1: IDENTITY, c2: mul(G, 2n), tag: mul(G, 3n) }] };
    const back = decodeHat(encodeHat(hat));
    expect(encodeHat(back)).toEqual(encodeHat(hat));
  });

  it("reject wrong lengths, versions and an identity lock sum on a non-empty hat", () => {
    const hat = { base: G, lockSum: mul(G, 5n), cards: [{ c1: mul(G, 4n), c2: mul(G, 2n), tag: mul(G, 3n) }] };
    const bytes = encodeHat(hat);
    expect(() => decodeHat(bytes.subarray(0, bytes.length - 1))).toThrow(/length/);
    expect(() => decodeHat(new Uint8Array([...bytes, 0]))).toThrow(/length/);
    expect(() => decodeHat(new Uint8Array([2, ...bytes.subarray(1)]))).toThrow(/version/);
    expect(() => decodeHat(encodeHat({ ...hat, lockSum: IDENTITY }))).toThrow(/identity/);
    expect(() => decodeKeyProof(new Uint8Array(95))).toThrow(/length/);
    expect(() => decodeReveal(new Uint8Array(69))).toThrow(/length/);
  });

  it("reject a mix proof with the wrong number of rounds", () => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setUint32(0, 79);
    expect(() => decodeMixProof(b, 3)).toThrow(/rounds/);
  });

  it("carry bytes as base64", () => {
    const b = Uint8Array.from({ length: 70_000 }, (_, i) => i * 7);
    expect(fromBase64(toBase64(b))).toEqual(b);
  });
});
