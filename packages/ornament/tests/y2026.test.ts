import { describe, expect, it } from "vitest";
import { y2026 } from "../src/index.ts";
import { assertWellFormed, inputOf, seedOf } from "./helpers.ts";

const finishOf = (i: number) => y2026.traits(inputOf(i)).find((a) => a.key === "Finish")!.value;

// The art pass must stay under this, so the realm can draw any ornament in one read.
const MAX_SVG_BYTES = 24 * 1024;

describe("y2026", () => {
  it("rolls gold about 1 in 50 and glass about 1 in 500", () => {
    const counts = { matte: 0, gold: 0, glass: 0 } as Record<string, number>;
    const n = 20_000;
    for (let i = 0; i < n; i++) counts[finishOf(i)]!++;
    // Expected 400 gold and 40 glass.
    expect(counts.gold).toBeGreaterThan(330);
    expect(counts.gold).toBeLessThan(470);
    expect(counts.glass).toBeGreaterThan(20);
    expect(counts.glass).toBeLessThan(62);
  });

  it("draws well-formed SVG under the size limit", () => {
    let largest = 0;
    let total = 0;
    const n = 2_000;
    for (let i = 0; i < n; i++) {
      const svg = y2026.render(inputOf(i, { name: i % 3 === 0 ? "Ada Lovelace" : "", charms: i % 5 === 0 ? ["detective", "ghost", "host"] : [] }));
      expect(svg).not.toMatch(/NaN|undefined|Infinity|\[object/);
      assertWellFormed(svg);
      largest = Math.max(largest, svg.length);
      total += svg.length;
    }
    console.log(`SVG bytes over ${n} seeds: average ${Math.round(total / n)}, largest ${largest}`);
    expect(largest).toBeLessThan(MAX_SVG_BYTES);
  });

  it("is the same for the same input", () => {
    const a = inputOf(7, { name: "Ada", charms: ["ghost"] });
    expect(y2026.render({ ...a })).toBe(y2026.render(a));
  });

  it("draws charms in a fixed order", () => {
    expect(y2026.render(inputOf(3, { charms: ["host", "detective"] }))).toBe(y2026.render(inputOf(3, { charms: ["detective", "host"] })));
  });

  it("takes only the family from the round seed", () => {
    const familyOf = (round: number) => y2026.traits(inputOf(11, { roundSeed: seedOf("round", round) }));
    const base = familyOf(0);
    const families = new Set<string>();
    for (let r = 0; r < 20; r++) {
      const t = familyOf(r);
      families.add(t.find((a) => a.key === "Family")!.value);
      expect(t.filter((a) => a.key !== "Family")).toEqual(base.filter((a) => a.key !== "Family"));
    }
    expect(families.size).toBe(5);
  });

  it("escapes the monogram and leaves the card out when bare", () => {
    const named = y2026.render(inputOf(1, { name: "<x> &y" }));
    expect(named).toContain(">&lt;&amp;</text>");
    const bare = y2026.render(inputOf(1, { bare: true }));
    expect(bare).not.toContain('rx="18"');
    expect(bare).not.toContain("SECRET SANTA");
  });
});
