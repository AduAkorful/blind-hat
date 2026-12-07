import { describe, expect, it } from "vitest";
import { REF, addresses, quickDraw, quickRead, secretsFor } from "./helpers.ts";

// Each draw does the full algebra of joining and opening, without the proofs,
// which draw.test.ts covers. BLINDHAT_FAIRNESS_RUNS=480 repeats the prototype's run.
const RUNS = Number(process.env.BLINDHAT_FAIRNESS_RUNS ?? 48);

const oneCircle = (to: number[]): boolean => {
  const seen = new Set<number>();
  for (let at = 0; !seen.has(at); at = to[at]!) seen.add(at);
  return seen.size === to.length;
};

describe("a draw of five", () => {
  it(`never draws yourself and always makes one circle (${RUNS} draws)`, () => {
    const circles = new Map<string, number>();
    for (let t = 0; t < RUNS; t++) {
      const members = addresses(5);
      const secrets = secretsFor(5);
      const to = quickRead(REF, quickDraw(REF, members, secrets), members, secrets).map((a) => members.indexOf(a));
      expect(to.every((r, j) => r >= 0 && r !== j)).toBe(true);
      expect(oneCircle(to)).toBe(true);
      circles.set(to.join(""), (circles.get(to.join("")) ?? 0) + 1);
    }
    // 24 circles through five people; with 480 draws every one should appear
    if (RUNS >= 480) expect(circles.size).toBe(24);
    console.log(`${RUNS} draws: ${circles.size}/24 circles, each ${Math.min(...circles.values())}-${Math.max(...circles.values())} times`);
  });
});
