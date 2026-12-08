import { describe, expect, it } from "vitest";
import { type Design, type Input, awards2026, birthday2026, designs, secretSanta2026 } from "../src/index.ts";
import { assertWellFormed, inputOf, seedOf } from "./helpers.ts";

// A design must stay under this, so a realm can draw any keepsake in one read.
const MAX_SVG_BYTES = 24 * 1024;

const traitOf = (d: Design, input: Input, key: string) => d.traits(input).find((a) => a.key === key)?.value;
const forDesign = (d: Design, i: number, over: Partial<Input> = {}) =>
  inputOf(i, d.kind === "award" ? { design: d.id, occasion: "", award: ["first-round", "detective", "watchdog", "host", "spark", "later"][i % 6]!, title: "Later award", ...over } : { design: d.id, ...over });

describe("every design", () => {
  for (const d of [secretSanta2026, awards2026, birthday2026]) {
    describe(d.id, () => {
      it("is listed under its id", () => {
        expect(designs.get(d.id)).toBe(d);
      });

      it("draws well-formed SVG under the size limit", () => {
        let largest = 0;
        let total = 0;
        const n = 2_000;
        for (let i = 0; i < n; i++) {
          const svg = d.render(
            forDesign(d, i, {
              name: i % 3 === 0 ? "Ada Lovelace" : i % 3 === 1 ? "" : "Ŋɔɛ Adjei",
              charms: i % 5 === 0 ? ["detective", "ghost", "host"] : [],
              facts: [
                { key: "kept", value: i % 9 },
                { key: "hosted", value: i % 4 },
                { key: "detective", value: i % 25 },
              ],
              theme: i % 7 === 0 ? (d.themes[i % (d.themes.length || 1)]?.key ?? "") : "",
            }),
          );
          expect(svg).not.toMatch(/NaN|undefined|Infinity|\[object/);
          assertWellFormed(svg);
          largest = Math.max(largest, svg.length);
          total += svg.length;
        }
        console.log(`${d.id}: SVG bytes over ${n} seeds, average ${Math.round(total / n)}, largest ${largest}`);
        expect(largest).toBeLessThan(MAX_SVG_BYTES);
      });

      it("is the same for the same input", () => {
        const a = forDesign(d, 7, { name: "Ada", charms: ["ghost"], facts: [{ key: "kept", value: 2 }] });
        expect(d.render({ ...a })).toBe(d.render(a));
      });

      it("never puts raw name or title text in the SVG", () => {
        const svg = d.render(forDesign(d, 1, { name: "<x> &y", title: "<t>" }));
        expect(svg).not.toContain("<x>");
        expect(svg).not.toContain("<t>");
        assertWellFormed(svg);
      });

      it("leaves the card out when bare", () => {
        const bare = d.render(forDesign(d, 1, { bare: true }));
        expect(bare).not.toContain('rx="18"');
      });
    });
  }
});

describe("keepsake designs", () => {
  it("roll gold about 1 in 50, and Secret Santa glass about 1 in 500", () => {
    for (const d of [secretSanta2026, birthday2026]) {
      const counts: Record<string, number> = { matte: 0, gold: 0, glass: 0 };
      const n = 20_000;
      for (let i = 0; i < n; i++) counts[traitOf(d, inputOf(i, { design: d.id }), "Finish")!]!++;
      // Expected 400 gold, and 40 glass where the design has glass (gold then takes all 1,442 of 65,536).
      const gold = d === birthday2026 ? 440 : 400;
      expect(counts.gold).toBeGreaterThan(gold - 70);
      expect(counts.gold).toBeLessThan(gold + 70);
      if (d === secretSanta2026) {
        expect(counts.glass).toBeGreaterThan(20);
        expect(counts.glass).toBeLessThan(62);
      } else expect(counts.glass).toBe(0);
    }
  });

  it("let the host's theme pick the colours, and the round seed pick them otherwise", () => {
    for (const d of [secretSanta2026, birthday2026]) {
      for (const th of d.themes) {
        for (let r = 0; r < 5; r++) expect(traitOf(d, inputOf(3, { design: d.id, roundSeed: seedOf("round", r), theme: th.key }), "Theme")).toBe(th.name);
      }
      const seen = new Set<string>();
      for (let r = 0; r < 40; r++) seen.add(traitOf(d, inputOf(3, { design: d.id, roundSeed: seedOf("round", r) }), "Theme")!);
      expect(seen.size).toBe(d.themes.length);
      // An unknown theme falls back to the round seed.
      expect(traitOf(d, inputOf(3, { design: d.id, theme: "nope" }), "Theme")).toBe(traitOf(d, inputOf(3, { design: d.id }), "Theme"));
    }
  });

  it("take only the colours from the round seed", () => {
    const d = secretSanta2026;
    const base = d.traits(inputOf(11));
    for (let r = 0; r < 20; r++) {
      const t = d.traits(inputOf(11, { roundSeed: seedOf("round", r) }));
      const keep = (a: { key: string }) => a.key !== "Theme" && a.key !== "Palette";
      expect(t.filter(keep)).toEqual(base.filter(keep));
    }
  });
});

describe("secret-santa-2026", () => {
  const d = secretSanta2026;

  it("draws charms in a fixed order", () => {
    expect(d.render(inputOf(3, { charms: ["host", "detective"] }))).toBe(d.render(inputOf(3, { charms: ["detective", "host"] })));
  });

  it("shows the record: a bead per keepsake kept, up to six, and a neon loop for hosts", () => {
    const at = (kept: number, hosted = 0) => d.render(inputOf(5, { facts: [{ key: "kept", value: kept }, { key: "hosted", value: hosted }] }));
    expect(at(0)).not.toBe(at(1));
    expect(at(6)).toBe(at(9));
    expect(at(1, 0)).not.toBe(at(1, 1));
    expect(at(1, 1)).toBe(at(1, 5));
  });

  it("labels an occasion it does not know BLIND HAT", () => {
    expect(d.render(inputOf(1, { occasion: "unknown" }))).not.toBe(d.render(inputOf(1)));
  });
});

describe("awards-2026", () => {
  const d = awards2026;
  const award = (key: string, over: Partial<Input> = {}) => inputOf(2, { design: d.id, occasion: "", award: key, title: "Season 2027", ...over });

  it("gives every medal of one award the same colours", () => {
    const pal = (i: number) => traitOf(d, { ...award("detective"), seed: seedOf("seed", i), roundSeed: seedOf("award", 1) }, "Palette");
    for (let i = 1; i < 10; i++) expect(pal(i)).toBe(pal(0));
  });

  it("adds a pip on the rim for each time, up to twenty", () => {
    const pips = (n: number) => d.render(award("detective", { facts: [{ key: "detective", value: n }] }));
    expect(pips(0)).not.toBe(pips(1));
    expect(pips(20)).toBe(pips(30));
  });

  it("draws an award it does not know with the realm's label", () => {
    expect(d.render(award("later", { title: "Season 2027" }))).not.toBe(d.render(award("later", { title: "Season 2028" })));
  });
});
