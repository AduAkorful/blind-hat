// Keepsakes and awards drawn in the browser. The realm gives the Input
// (KeepsakeInput / AwardInput through vm/qeval) and packages/ornament draws
// the same SVG the chain serves, byte for byte, with no read gas.
import type { Rpc } from "@blind-hat/chain";
import { type Input, designs } from "@blind-hat/ornament";
import { hexToBytes } from "@noble/hashes/utils.js";
import { Problem } from "./errors.ts";

type Tok = { k: "hex" | "str" | "int" | "bool"; v: string };

/** The values in a gno-printed result, in order. */
export function qevalTokens(s: string): Tok[] {
  const re = /\(slice\[0x([0-9A-Fa-f]*)\] \[\]uint8\)|\("((?:[^"\\]|\\.)*)" string\)|\(( ?) string\)|\((-?\d+) int\)|\((true|false) bool\)/g;
  const out: Tok[] = [];
  for (const m of s.matchAll(re)) {
    if (m[1] !== undefined) out.push({ k: "hex", v: m[1] });
    else if (m[2] !== undefined) out.push({ k: "str", v: JSON.parse(`"${m[2]}"`) as string });
    else if (m[3] !== undefined) out.push({ k: "str", v: "" });
    else if (m[4] !== undefined) out.push({ k: "int", v: m[4] });
    else out.push({ k: "bool", v: m[5]! });
  }
  return out;
}

/** Reads an ornament Input from the qeval of KeepsakeInput or AwardInput. */
export function parseInput(s: string): Input {
  const t = qevalTokens(s);
  if (t.length < 8 || t[0]!.k !== "hex" || t[1]!.k !== "hex") throw new Problem("missing", "The picture's details could not be read.");
  const [seed, roundSeed, name, occasion, design, theme, award, title] = t;
  const charms: string[] = [];
  const facts: { key: string; value: number }[] = [];
  let bare = false;
  for (let i = 8; i < t.length; i++) {
    const x = t[i]!;
    if (x.k === "str" && t[i + 1]?.k === "int") facts.push({ key: x.v, value: Number(t[++i]!.v) });
    else if (x.k === "str") charms.push(x.v);
    else if (x.k === "bool") bare = x.v === "true";
  }
  return {
    seed: hexToBytes(seed!.v.toLowerCase()),
    roundSeed: hexToBytes(roundSeed!.v.toLowerCase()),
    name: name!.v,
    occasion: occasion!.v,
    design: design!.v,
    theme: theme!.v,
    award: award!.v,
    title: title!.v,
    charms: charms as Input["charms"],
    facts,
    bare,
  };
}

/** Draws an Input with its design. Throws Problem when this app does not know the design yet. */
export function draw(input: Input): string {
  const d = designs.get(input.design);
  if (!d) throw new Problem("missing", `This app cannot draw the design "${input.design}" yet. The chain's own picture is still there.`);
  return d.render(input);
}

const TOKEN = /^[0-9a-z-]{1,80}$/;

async function inputFor(rpc: Rpc, realm: string, fn: "KeepsakeInput" | "AwardInput", tid: string): Promise<Input> {
  if (!TOKEN.test(tid)) throw new Problem("precheck", "Not a token id.");
  return parseInput(await rpc.qeval(realm, `${fn}("${tid}")`));
}

/** A keepsake's SVG, such as for token "3-1". */
export async function keepsakePicture(rpc: Rpc, realm: string, tid: string): Promise<{ input: Input; svg: string }> {
  const input = await inputFor(rpc, realm, "KeepsakeInput", tid);
  return { input, svg: draw(input) };
}

/** An award's SVG, such as for token "<address>-first-round". */
export async function awardPicture(rpc: Rpc, realm: string, tid: string): Promise<{ input: Input; svg: string }> {
  const input = await inputFor(rpc, realm, "AwardInput", tid);
  return { input, svg: draw(input) };
}

/** The address of the SVG the chain itself serves, for sharing and as a fallback. */
export const chainPicturePath = (designPath: string, kind: "keepsake" | "award", tid: string): string => `${designPath}:${kind}/${tid}.svg`;
