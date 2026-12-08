// Shared pieces every design draws with. Integer maths only, and every number
// printed in base 10, so realms/lib/ornament gives the same bytes.
import { sha256 } from "@noble/hashes/sha2.js";

/** A badge charm hung on the ornament. Charms are drawn in this order. */
export type Charm = "detective" | "ghost" | "host";
export const CHARMS: readonly Charm[] = ["detective", "ghost", "host"];

/** A fact from the owner's record, for a design that shows it. Values are whole numbers. */
export interface Fact {
  key: string;
  value: number;
}

/**
 * The facts the realm gives a design, in this order. Most are live: they are
 * read from the owner's record each time the ornament is drawn.
 */
export const FACT_KEYS = ["kept", "hosted", "finished", "watchdog", "spark", "detective", "group", "year", "since"] as const;

/** A theme a host can pick: a key the realm stores and a name for people. */
export interface Theme {
  key: string;
  name: string;
}

/** Everything an ornament is drawn from. */
export interface Input {
  /** 32 bytes: the ornament's own seed. */
  seed: Uint8Array;
  /** 32 bytes: the round's seed, which picks the palette family the round shares. */
  roundSeed: Uint8Array;
  /** The member's profile name when the token was minted. */
  name: string;
  /** The occasion key, such as "secret-santa"; empty for awards. */
  occasion: string;
  /** The design id, such as "secret-santa-2026". */
  design: string;
  /** The theme key the host picked; empty or unknown means the round seed picks. */
  theme: string;
  /** The award key, for award tokens; empty for keepsakes. */
  award: string;
  /** The round's title, or the award's label. */
  title: string;
  /** Badge charms, in any order. */
  charms: readonly Charm[];
  /** Facts from the owner's record. */
  facts: readonly Fact[];
  /** Leave out the card background, so the ornament can be placed in a wreath or tree. */
  bare: boolean;
}

/** One metadata attribute, as GRC721 metadata lists them. */
export interface Attribute {
  key: string;
  value: string;
}

/** A design draws one kind of token: round keepsakes or awards. A published design never changes. */
export interface Design {
  id: string;
  kind: "keepsake" | "award";
  themes: readonly Theme[];
  render(input: Input): string;
  traits(input: Input): Attribute[];
}

/** The value of a fact, or 0 when the input does not have it. */
export function factOf(input: Input, key: string): number {
  for (const f of input.facts) if (f.key === key) return f.value;
  return 0;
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

// ---------- a stroke alphabet on a 4 x 6 grid, so letters look the same everywhere, with no fonts

const GLYPHS: Record<string, string> = {
  A: "0,6 0,2 2,0 4,2 4,6|0,4 4,4",
  B: "0,3 0,0 3,0 4,1 4,2 3,3 0,3 0,6 3,6 4,5 4,4 3,3",
  C: "4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5",
  D: "0,0 0,6 2,6 4,4 4,2 2,0 0,0",
  E: "4,0 0,0 0,6 4,6|0,3 3,3",
  F: "4,0 0,0 0,6|0,3 3,3",
  G: "4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,3 2,3",
  H: "0,0 0,6|4,0 4,6|0,3 4,3",
  I: "1,0 3,0|2,0 2,6|1,6 3,6",
  J: "4,0 4,5 3,6 1,6 0,5",
  K: "0,0 0,6|4,0 0,4|1,3 4,6",
  L: "0,0 0,6 4,6",
  M: "0,6 0,0 2,3 4,0 4,6",
  N: "0,6 0,0 4,6 4,0",
  O: "1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0",
  P: "0,6 0,0 3,0 4,1 4,2 3,3 0,3",
  Q: "1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0|2,4 4,6",
  R: "0,6 0,0 3,0 4,1 4,2 3,3 0,3|2,3 4,6",
  S: "4,1 3,0 1,0 0,1 0,2 1,3 3,3 4,4 4,5 3,6 1,6 0,5",
  T: "0,0 4,0|2,0 2,6",
  U: "0,0 0,5 1,6 3,6 4,5 4,0",
  V: "0,0 2,6 4,0",
  W: "0,0 1,6 2,3 3,6 4,0",
  X: "0,0 4,6|4,0 0,6",
  Y: "0,0 2,3 4,0|2,3 2,6",
  Z: "0,0 4,0 0,6 4,6",
  "0": "1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0|1,5 3,1",
  "1": "1,1 2,0 2,6|1,6 3,6",
  "2": "0,1 1,0 3,0 4,1 4,2 0,6 4,6",
  "3": "0,1 1,0 3,0 4,1 4,2 3,3 4,4 4,5 3,6 1,6 0,5|1,3 3,3",
  "4": "3,6 3,0 0,4 4,4",
  "5": "4,0 0,0 0,3 3,3 4,4 4,5 3,6 0,6",
  "6": "4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,4 3,3 0,3",
  "7": "0,0 4,0 1,6",
  "8": "1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3 1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3",
  "9": "4,3 1,3 0,2 0,1 1,0 3,0 4,1 4,5 3,6 1,6 0,5",
  "-": "1,3 3,3",
  "+": "0,3 4,3|2,1 2,5",
  ".": "2,5 2,6",
  "'": "2,0 2,2",
  "&": "4,6 1,2 1,1 2,0 3,1 3,2 0,4 0,5 1,6 2,6 4,4",
};
// For characters the alphabet does not have: one of three marks, chosen by the code point.
const MARKS = ["2,0 4,3 2,6 0,3 2,0|2,2 2,4", "0,3 4,3|2,1 2,5|1,2 3,4|3,2 1,4", "1,0 3,0 4,2 3,6 1,6 0,2 1,0"];
// Common accented Latin letters draw as their base letter.
const BASE_OF = "AÀÁÂÄÃÅàáâäãå CÇç EÈÉÊËèéêëƐɛ IÌÍÎÏìíîï NÑñŊŋ OÒÓÔÖÕØòóôöõøƆɔ UÙÚÛÜùúûü YÝýÿ";
const BASE: Record<string, string> = {};
for (const group of BASE_OF.split(" ")) {
  const [base, ...rest] = Array.from(group);
  for (const c of rest) BASE[c] = base!;
}

/** The strokes of one character: lines of grid points, "x,y x,y|x,y …". */
export function glyphOf(ch: string): string {
  const up = ch >= "a" && ch <= "z" ? ch.toUpperCase() : ch;
  return GLYPHS[up] ?? GLYPHS[BASE[up] ?? ""] ?? MARKS[ch.codePointAt(0)! % MARKS.length]!;
}

/** Path data for text in the stroke alphabet: letters 4s wide and 6s tall, 2s apart, top left at (x, y). */
export function textPath(text: string, x: number, y: number, s: number): string {
  let d = "";
  let cx = x;
  for (const ch of text) {
    if (ch !== " ") {
      for (const line of glyphOf(ch).split("|")) {
        let first = true;
        for (const p of line.split(" ")) {
          d += (first ? "M" : "L") + (cx + Number(p[0]) * s) + " " + (y + Number(p[2]) * s);
          first = false;
        }
      }
    }
    cx += 6 * s;
  }
  return d;
}

/** The width of text in the stroke alphabet at scale s. */
export const textWidth = (text: string, s: number): number => Array.from(text).length * 6 * s - 2 * s;

/** Text in the stroke alphabet, centred on cx, its top at y. */
export const strokeText = (text: string, cx: number, y: number, s: number, color: string, width: string, extra = ""): string =>
  `<path d="${textPath(text, cx - div(textWidth(text, s), 2), y, s)}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" fill="none"${extra}/>`;

// ---------- small shapes

/** A circle. */
export const dot = (x: number, y: number, r: number, fill: string, extra = ""): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${extra}/>`;

/** A rotate attribute, or nothing for 0 degrees. */
export const rot = (a: number, cx: number, cy: number): string => (a === 0 ? "" : ` transform="rotate(${a} ${cx} ${cy})"`);

/** The point at radius r and step j of twenty around (cx, cy), from the top, clockwise. */
export const pt = (cx: number, cy: number, r: number, j: number): [number, number] => [cx + div(C20[j % 20]! * r, 1000), cy + div(S20[j % 20]! * r, 1000)];

/** A five-pointed star's path data. */
export function starPath(cx: number, cy: number, ro: number, ri: number): string {
  let d = "";
  for (let k = 0; k < 10; k++) {
    const r = k % 2 === 0 ? ro : ri;
    d += (k === 0 ? "M" : "L") + (cx + div(C20[k * 2]! * r, 1000)) + " " + (cy + div(S20[k * 2]! * r, 1000));
  }
  return d + "Z";
}

/** A band across a 240-wide card that bends like a latitude on a sphere seen from a little above. */
export const curvedBand = (y: number, h: number, bulge: number, fill: string, extra = ""): string =>
  `<path d="M0 ${y}Q120 ${y + 2 * bulge} 240 ${y}L240 ${y + h}Q120 ${y + h + 2 * bulge} 0 ${y + h}Z" fill="${fill}"${extra}/>`;

export { sha256 };
