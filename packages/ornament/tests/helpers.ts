import { sha256 } from "@noble/hashes/sha2.js";
import type { Charm, Input } from "../src/index.ts";

export const seedOf = (label: string, i = 0): Uint8Array => sha256(new TextEncoder().encode(`${label}/${i}`));

export const inputOf = (i: number, over: Partial<Input> = {}): Input => ({
  seed: seedOf("seed", i),
  roundSeed: seedOf("round", 0),
  name: "",
  occasion: "secret-santa",
  design: "secret-santa-2026",
  theme: "",
  award: "",
  title: "",
  charms: [] as Charm[],
  facts: [],
  bare: false,
  ...over,
});

/** Throws unless every tag is closed in order. Enough for the generator's output. */
export function assertWellFormed(svg: string): void {
  const stack: string[] = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
    const [, close, name, self] = m;
    if (self) continue;
    if (close) {
      if (stack.pop() !== name) throw new Error(`unexpected </${name}> at ${m.index}`);
    } else stack.push(name!);
  }
  if (stack.length) throw new Error(`unclosed <${stack.join("><")}>`);
}
