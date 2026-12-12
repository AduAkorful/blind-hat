import { type MemberView, type RoundView, testAddress } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { claimable, groupOf, treeOf } from "../src/returning.ts";

const D = 24 * 3600;
const A = (n: string) => testAddress(n);
const names = ["me", "ben", "cleo", "dan", "eve", "fay", "gus"];
const member = (n: string, o: Partial<MemberView> = {}): MemberView => ({ addr: A(n), name: n, out: "", keepsake: "", keptName: "", keptAt: 0, guess: "", card: -1, ...o }) as MemberView;
const round = (id: number, who: string[], o: Partial<RoundView> = {}): RoundView =>
  ({ id, host: A(who[0]!), cancelled: false, exchangeAt: 1_767_225_600 + id * D, revealAt: 0, members: who.map((n) => member(n)), invited: [], ...o }) as RoundView;

describe("treeOf", () => {
  it("lists the wallet's own ornaments, oldest first", () => {
    const r1 = round(1, names.slice(0, 4), { members: names.slice(0, 4).map((n) => member(n, n === "me" ? { keepsake: "1-1", keptName: "Me", keptAt: 5 } : {})) });
    const r2 = round(2, names.slice(0, 4));
    const r3 = round(3, names.slice(0, 4), { exchangeAt: 1_860_000_000, members: names.slice(0, 4).map((n) => member(n, n === "me" ? { keepsake: "3-2", keptAt: 9 } : { keepsake: "3-1" })) });
    const tree = treeOf(A("me"), [r3, r2, r1]);
    expect(tree.map((t) => [t.token, t.year])).toEqual([["1-1", 2026], ["3-2", 2028]]);
  });
});

describe("claimable", () => {
  const wallet = (o: object = {}) => ({ awards: [], claimable: [], ...o });
  it("adds detective and host with their round to the realm's list, and skips held awards", () => {
    const six = names.slice(0, 6);
    // me hosts a round of six where everyone kept, and named the Santa of the card before mine.
    const r = round(7, six, {
      host: A("me"),
      members: six.map((n, i) => member(n, { keepsake: `7-${i + 1}`, card: i, guess: n === "me" ? A(six[5]!) : "" })),
    });
    const got = claimable(A("me"), [r], wallet({ claimable: ["spark"] }));
    expect(got).toEqual(expect.arrayContaining([{ key: "spark", round: 0 }, { key: "host", round: 7 }, { key: "detective", round: 7 }, { key: "first-round", round: 0 }]));
    const held = claimable(A("me"), [r], wallet({ claimable: ["spark"], awards: [{ key: "host" }, { key: "spark" }] }));
    expect(held.map((c) => c.key).sort()).toEqual(["detective", "first-round"]);
  });
  it("gives no round-based awards for a group of five", () => {
    const five = names.slice(0, 5);
    const r = round(8, five, { host: A("me"), members: five.map((n, i) => member(n, { keepsake: `8-${i + 1}` })) });
    expect(claimable(A("me"), [r], wallet()).map((c) => c.key)).toEqual(["first-round"]);
  });
});

describe("groupOf", () => {
  it("keeps rounds that share four people and half the larger round", () => {
    const base = round(5, names.slice(0, 6));
    const same = round(3, names.slice(0, 4)); // 4 shared, larger round has 6: 4*2 >= 6
    const few = round(2, ["me", "ben", "cleo", "x1", "x2", "x3"]); // 3 shared
    const half = round(4, [...names.slice(0, 4), "y1", "y2", "y3", "y4"]); // 4 shared of 8: exactly half
    const less = round(1, [...names.slice(0, 4), "z1", "z2", "z3", "z4", "z5"]); // 4 of 9
    const cancelled = round(6, names.slice(0, 6), { cancelled: true });
    expect(groupOf(base, [few, same, less, half, cancelled, base]).map((r) => r.id)).toEqual([5, 4, 3]);
  });
});
