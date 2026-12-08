import { describe, expect, it } from "vitest";
import { type Input, Rand, charmsInOrder, escapeXml, factOf, glyphOf, initials, textPath, textWidth } from "../src/index.ts";
import { div } from "../src/toolkit.ts";
import { seedOf } from "./helpers.ts";

describe("Rand", () => {
  it("is the same for the same label and seed, and differs otherwise", () => {
    const take = (r: Rand) => Array.from({ length: 80 }, () => r.byte());
    const a = take(new Rand("x", seedOf("s")));
    expect(take(new Rand("x", seedOf("s")))).toEqual(a);
    expect(take(new Rand("y", seedOf("s")))).not.toEqual(a);
    expect(take(new Rand("x", seedOf("t")))).not.toEqual(a);
  });

  it("keeps the label and seed apart", () => {
    const first = (label: string, seed: number[]) => {
      const r = new Rand(label, Uint8Array.from(seed));
      return Array.from({ length: 8 }, () => r.byte());
    };
    expect(first("ab", [0x63])).not.toEqual(first("a", [0x62, 0x63]));
  });

  it("stays in range", () => {
    const r = new Rand("range", seedOf("s"));
    for (let i = 0; i < 1000; i++) {
      const v = r.int(7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
    }
  });
});

describe("helpers", () => {
  it("divides toward zero, as Go does", () => {
    expect(div(7, 2)).toBe(3);
    expect(div(-7, 2)).toBe(-3);
    expect(div(-951 * 9, 1000)).toBe(-8);
  });

  it("escapes XML", () => {
    expect(escapeXml(`a<b>&"c'`)).toBe("a&lt;b&gt;&amp;&quot;c'");
  });

  it("takes initials by code point", () => {
    expect(initials("ada lovelace")).toBe("AL");
    expect(initials("  Grace   Brewster Hopper ")).toBe("GB");
    expect(initials("élodie")).toBe("é");
    expect(initials("🎅 claus")).toBe("🎅C");
    expect(initials("")).toBe("");
    expect(initials("<b> &")).toBe("<&");
  });

  it("orders charms and drops repeats", () => {
    expect(charmsInOrder(["host", "detective", "host"])).toEqual(["detective", "host"]);
  });
});

describe("stroke text", () => {
  it("uppercases only a to z, folds accented letters to their base, and marks the rest", () => {
    expect(glyphOf("a")).toBe(glyphOf("A"));
    expect(glyphOf("é")).toBe(glyphOf("E"));
    expect(glyphOf("Ŋ")).toBe(glyphOf("N"));
    expect(glyphOf("ɔ")).toBe(glyphOf("O"));
    expect(glyphOf("🎅")).not.toBe("");
    expect(glyphOf("ß")).not.toBe(glyphOf("S"));
  });

  it("draws in whole numbers and skips spaces", () => {
    expect(textPath("A B", 10, 20, 2)).toMatch(/^M[\d L M]+$/);
    expect(textPath("A B", 0, 0, 1)).toBe(textPath("A", 0, 0, 1) + textPath("B", 12, 0, 1));
    expect(textWidth("AB", 2)).toBe(20);
  });
});

describe("facts", () => {
  it("reads a fact by key, and 0 when missing", () => {
    const input = { facts: [{ key: "kept", value: 3 }] } as unknown as Input;
    expect(factOf(input, "kept")).toBe(3);
    expect(factOf(input, "hosted")).toBe(0);
  });
});
