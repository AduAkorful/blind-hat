import type { MemberView, RoundView } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { hatLine } from "../src/app/hats.ts";

const D = 86400;
const T = 1_800_000_000;
const ME = "g1me";
const m = (addr: string, o: Partial<MemberView> = {}): MemberView =>
  ({ addr, name: addr.slice(2), out: "", asked: false, joinPos: 0, owesMix: false, opened: false, guess: "", card: -1, ...o }) as MemberView;
const round = (o: Partial<RoundView> = {}): RoundView =>
  ({ id: 1, host: "g1host", cancelled: false, registerBy: T + D, drawBy: T + 3 * D, exchangeAt: T + 5 * D, revealAt: T + 6 * D, startedAt: 0, roundSeed: "", phase: "", refunded: false, redraws: 0, members: [], invited: [], requests: [], links: [], ...o }) as RoundView;

describe("hatLine", () => {
  it("says what each stage needs", () => {
    expect(hatLine(round({ cancelled: true }), ME, T)).toMatchObject({ section: "done" });
    expect(hatLine(round({ invited: [{ addr: ME, via: "wallet" }] }), ME, T)).toMatchObject({ section: "play", needsYou: true });
    expect(hatLine(round({ members: [m(ME), m("g1ben")] }), ME, T)).toMatchObject({ section: "play", needsYou: false, line: expect.stringMatching(/^2 names in\. Names close/) });
    expect(hatLine(round({ members: [m(ME, { joinPos: -1 })] }), ME, T).line).toBe("Shuffle your card in again.");
    expect(hatLine(round({ members: [m(ME, { owesMix: true }), m("g1ben")], redraws: 1 }), ME, T).line).toBe("Shuffle the hat once more.");
    expect(hatLine(round({ members: [m(ME, { out: "removed" })] }), ME, T)).toMatchObject({ section: "done" });
    expect(hatLine(round({ requests: [{ addr: ME, status: "pending" } as never] }), ME, T).line).toMatch(/approve/);
    expect(hatLine(round({ host: ME }), ME, T).line).toMatch(/hosting/);
  });
  it("follows the draw and exchange day", () => {
    const started = { startedAt: T };
    expect(hatLine(round({ ...started, members: [m(ME)] }), ME, T)).toMatchObject({ needsYou: true, line: expect.stringMatching(/Open your card by/) });
    expect(hatLine(round({ ...started, members: [m(ME, { opened: true }), m("g1ben")] }), ME, T).line).toBe("Waiting for 1 card to open.");
    const drawn = { ...started, roundSeed: "ab", members: [m(ME, { opened: true })] };
    expect(hatLine(round(drawn), ME, T).needsYou).toBe(false);
    expect(hatLine(round(drawn), ME, T + 5 * D + 1).line).toMatch(/Guess/);
    expect(hatLine(round({ ...drawn, revealAt: 0 }), ME, T + 5 * D + 1).line).toBe("Keep your ornament.");
    expect(hatLine(round(drawn), ME, T + 6 * D + 1).line).toMatch(/show your card/);
    const night = { ...drawn, members: [m(ME, { opened: true, card: 0 })] };
    expect(hatLine(round(night), ME, T + 6 * D + 1).section).toBe("play");
    expect(hatLine(round({ ...night, phase: "Finished" }), ME, T + 9 * D)).toMatchObject({ section: "done", line: "Finished." });
  });
});
