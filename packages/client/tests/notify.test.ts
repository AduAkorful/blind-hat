import { type MemberView, type RoundView, testAddress } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { notices } from "../src/notify.ts";

describe("notices", () => {
  const D = 24 * 3600;
  const me = testAddress("alice");
  const member = (o: Partial<MemberView> = {}): MemberView =>
    ({ addr: me, out: "", asked: false, done: true, owesMix: false, joinPos: 0, opened: false, guess: "", card: -1, claimed: false, ...o }) as MemberView;
  const round = (o: Partial<RoundView> = {}): RoundView =>
    ({
      id: 4,
      host: testAddress("host"),
      cancelled: false,
      createdAt: 10,
      registerBy: 1000,
      drawBy: 5 * D,
      exchangeAt: 6 * D,
      revealAt: 7 * D,
      startedAt: 0,
      roundSeed: "",
      redraws: 0,
      step: 3,
      lastChange: 20,
      invited: [],
      requests: [],
      members: [],
      flags: [],
      winners: [],
      prizeFixed: false,
      ...o,
    }) as RoundView;
  const kinds = (r: RoundView, now: number) => notices(me, [r], now).map((n) => n.kind);

  it("follows a member through a round", () => {
    expect(kinds(round({ invited: [{ addr: me, via: "" }] }), 100)).toEqual(["invited"]);
    expect(kinds(round({ members: [member({ owesMix: true, done: false })], redraws: 1 }), 100)).toEqual(["mix-owed", "redraw"]);
    expect(kinds(round({ members: [member({ asked: true })] }), 100)).toEqual(["asked-to-leave"]);
    expect(kinds(round({ members: [member({ joinPos: -1, done: false })], step: 9 }), 100)).toEqual(["register-again"]);
    expect(kinds(round({ members: [member()], startedAt: 2 * D }), 2 * D + 100)).toEqual(["open-now", "started"]);
    expect(kinds(round({ members: [member()], startedAt: 2 * D }), 4.5 * D)).toEqual(["draw-soon", "open-now", "started"]);
    expect(kinds(round({ members: [member({ opened: true })], startedAt: 2 * D, roundSeed: "ab" }), 6.5 * D)).toEqual(["exchange-day", "started"]);
    const prize = notices(me, [round({ members: [member({ opened: true, card: 2 })], startedAt: 2 * D, roundSeed: "ab", winners: [me], share: 50, prizeFixed: true })], 8 * D);
    expect(prize.map((n) => [n.kind, n.action])).toEqual([
      ["prize", true],
      ["reveal-night", false],
      ["exchange-day", false],
      ["started", false],
    ]);
  });
  it("tells a Detective of their prize before the first claim fixes the winners", () => {
    const revealed = (guess: string, pot: number) =>
      round({
        startedAt: 2 * D,
        roundSeed: "ab",
        detectivePot: pot,
        members: [member({ opened: true, card: 1, guess: testAddress("b") }), member({ addr: testAddress("b"), card: guess === "b" ? 0 : 3 }), member({ addr: testAddress("c"), card: 2 }), member({ addr: testAddress("d"), card: 3 })],
      });
    expect(kinds(revealed("b", 100), 8 * D)).toContain("prize");
    expect(kinds(revealed("x", 100), 8 * D)).not.toContain("prize");
    expect(kinds(revealed("b", 0), 8 * D)).not.toContain("prize");
  });
  it("tells the host and members about upheld flags and cancellations", () => {
    expect(kinds(round({ members: [member()], flags: [{ by: "x", offender: "y", part: "mix 3", time: 50 }] }), 100)).toEqual(["flag-upheld"]);
    expect(kinds(round({ members: [member()], cancelled: true }), 100)).toEqual(["cancelled"]);
  });
  it("offers the launch awards a wallet has earned in its rounds", () => {
    const six = (o: Partial<MemberView>[] = []) =>
      ["alice", "b", "c", "d", "e", "f"].map((n, i) => member({ addr: testAddress(n), card: i, keepsake: "", ...o[i] }));
    const awards = (r: RoundView, held: string[] = []) => notices(me, [r], 9 * D, new Set(held)).filter((n) => n.kind === "award").map((n) => n.id);
    const drawn = { startedAt: 2 * D, roundSeed: "ab", prizeFixed: false };
    // A keepsake earns first-round; naming your Santa (card before yours) in a round of six earns detective.
    expect(awards(round({ ...drawn, members: six([{ keepsake: "4-1", keptAt: 6 * D, guess: testAddress("f") }]) }))).toEqual(["award:detective:4", "award:first-round"]);
    expect(awards(round({ ...drawn, members: six([{ keepsake: "4-1", guess: testAddress("b") }]) }), ["first-round"])).toEqual([]);
    // The host of a finished round of six, but not of five.
    expect(awards(round({ ...drawn, host: me, members: six([{}, { keepsake: "4-2" }]) }))).toEqual(["award:host:4"]);
    expect(awards(round({ ...drawn, host: me, members: six([{}, { keepsake: "4-2" }, {}, {}, {}, { out: "left" }]) }))).toEqual([]);
  });
  it("tells a link joiner their request was answered", () => {
    expect(kinds(round({ requests: [{ addr: me, status: "approved", at: 30 }] as RoundView["requests"] }), 100)).toEqual(["approved"]);
  });
});
