// gno.land addresses: 20 bytes in bech32 with the "g" prefix.

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const PREFIX = "g";
const ADDRESS_BYTES = 20;

function polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GENERATOR[i]!;
  }
  return chk;
}

const expandPrefix = (hrp: string): number[] => [
  ...Array.from(hrp, (c) => c.charCodeAt(0) >>> 5),
  0,
  ...Array.from(hrp, (c) => c.charCodeAt(0) & 31),
];

/** Regroups 8-bit bytes into 5-bit words, padding the last one with zeros. */
function toWords(bytes: Uint8Array): number[] {
  const words: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >>> bits) & 31);
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  return words;
}

/** Encodes 20 bytes as a gno.land address. */
export function encodeAddress(bytes: Uint8Array): string {
  if (bytes.length !== ADDRESS_BYTES) throw new RangeError("an address is 20 bytes");
  const words = toWords(bytes);
  const mod = polymod([...expandPrefix(PREFIX), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (mod >>> (5 * (5 - i))) & 31);
  return PREFIX + "1" + [...words, ...checksum].map((w) => CHARSET[w]).join("");
}

/** Whether s is a well-formed gno.land address with a valid checksum. */
export function isAddress(s: string): boolean {
  if (s.length !== 40 || !s.startsWith(PREFIX + "1")) return false;
  const words = Array.from(s.slice(2), (c) => CHARSET.indexOf(c));
  if (words.some((w) => w < 0)) return false;
  return polymod([...expandPrefix(PREFIX), ...words]) === 1;
}

/**
 * The address gno's testutils.TestAddress(name) gives: the name padded with "_"
 * to 20 bytes. Realm tests and their fixtures use it.
 */
export function testAddress(name: string): string {
  const bytes = new TextEncoder().encode(name);
  if (bytes.length > ADDRESS_BYTES) throw new RangeError("a test address name is at most 20 bytes");
  const padded = new Uint8Array(ADDRESS_BYTES).fill("_".charCodeAt(0));
  padded.set(bytes);
  return encodeAddress(padded);
}
