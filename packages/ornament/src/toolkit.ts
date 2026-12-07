// Shared pieces every edition draws with. Integer maths only, and every number
// printed in base 10, so realms/lib/ornament gives the same bytes.
import { sha256 } from "@noble/hashes/sha2.js";

/** A badge charm hung on the ornament. Charms are drawn in this order. */
export type Charm = "detective" | "ghost" | "host";
export const CHARMS: readonly Charm[] = ["detective", "ghost", "host"];

/** Everything an ornament is drawn from. The realm stores these at mint time. */
export interface Input {
  /** 32 bytes: the ornament's own seed. */
  seed: Uint8Array;
  /** 32 bytes: the round's seed, which picks the palette family the round shares. */
  roundSeed: Uint8Array;
  /** The member's profile name when the keepsake was minted. */
  name: string;
  /** The occasion key, such as "secret-santa". */
  occasion: string;
  /** Badge charms, in any order. */
  charms: readonly Charm[];
  /** Leave out the card background, so the ornament can be placed in a wreath or tree. */
  bare: boolean;
}

/** One metadata attribute, as GRC721 metadata lists them. */
export interface Attribute {
  key: string;
  value: string;
}

/** An edition draws ornaments for one year. */
export interface Edition {
  year: number;
  render(input: Input): string;
  traits(input: Input): Attribute[];
}

const encoder = new TextEncoder();

/**
 * Seeded bytes: block i is SHA-256(label ‖ 0x00 ‖ seed ‖ u32 i), read in order.
 */
export class Rand {
  private readonly prefix: Uint8Array;
  private counter = 0;
  private buf: Uint8Array;
  private i = 0;

  constructor(label: string, seed: Uint8Array) {
    const l = encoder.encode(label);
    this.prefix = new Uint8Array(l.length + 1 + seed.length);
    this.prefix.set(l);
    this.prefix.set(seed, l.length + 1);
    this.buf = this.block();
  }

  private block(): Uint8Array {
    const m = new Uint8Array(this.prefix.length + 4);
    m.set(this.prefix);
    new DataView(m.buffer).setUint32(this.prefix.length, this.counter);
    return sha256(m);
  }

  byte(): number {
    if (this.i === 32) {
      this.counter++;
      this.buf = this.block();
      this.i = 0;
    }
    return this.buf[this.i++]!;
  }

  u16(): number {
    return this.byte() * 256 + this.byte();
  }

  /** A number below n. The bias is under n / 65536, fine for art. */
  int(n: number): number {
    return this.u16() % n;
  }
}

/** Integer division rounding toward zero, as Go's / does. */
export const div = (a: number, b: number): number => Math.trunc(a / b);

// Angles from the top, clockwise, times 1000: twenty steps of 18 degrees, twelve of 30.
export const C20 = [0, 309, 588, 809, 951, 1000, 951, 809, 588, 309, 0, -309, -588, -809, -951, -1000, -951, -809, -588, -309];
export const S20 = [-1000, -951, -809, -588, -309, 0, 309, 588, 809, 951, 1000, 951, 809, 588, 309, 0, -309, -588, -809, -951];
export const C12 = [0, 500, 866, 1000, 866, 500, 0, -500, -866, -1000, -866, -500];
export const S12 = [-1000, -866, -500, 0, 500, 866, 1000, 866, 500, 0, -500, -866];

/** Escapes text for SVG content and attribute values. */
export function escapeXml(s: string): string {
  let o = "";
  for (const c of s) {
    if (c === "&") o += "&amp;";
    else if (c === "<") o += "&lt;";
    else if (c === ">") o += "&gt;";
    else if (c === '"') o += "&quot;";
    else o += c;
  }
  return o;
}

/**
 * The first character of each of the first two words, split on spaces.
 * Characters are Unicode code points; only a–z are uppercased.
 */
export function initials(name: string): string {
  let o = "";
  let words = 0;
  for (const word of name.split(" ")) {
    if (word === "") continue;
    const first = Array.from(word)[0]!;
    o += first >= "a" && first <= "z" ? first.toUpperCase() : first;
    if (++words === 2) break;
  }
  return o;
}

/** Hex of the first n bytes. */
export function hexPrefix(b: Uint8Array, n: number): string {
  let o = "";
  for (let i = 0; i < n; i++) o += b[i]!.toString(16).padStart(2, "0");
  return o;
}

/** Charms from the input, once each, in the fixed order. */
export function charmsInOrder(charms: readonly Charm[]): Charm[] {
  return CHARMS.filter((c) => charms.includes(c));
}

export { sha256 };
