import type { Notice } from "@blind-hat/client";
import { describe, expect, it } from "vitest";
import { current, keepSeen, noticePath, noticeWords, toAnnounce, unseen, whenWords } from "../src/app/notices.ts";

const n = (o: Partial<Notice> = {}): Notice => ({ id: "4:open-now:0", round: 4, kind: "open-now", time: 100, path: "rounds/4/open", action: true, ...o });

describe("noticeWords", () => {
  it("gives an action word only when something is asked", () => {
    expect(noticeWords(n(), null)).toEqual({ text: "Open your card to learn who you give to.", action: "Open" });
    expect(noticeWords(n({ kind: "started", action: false }), null).action).toBeNull();
    expect(noticeWords(n({ kind: "exchange-day", action: true }), null).action).toBe("Guess");
    expect(noticeWords(n({ kind: "exchange-day", action: false }), null).action).toBeNull();
    expect(noticeWords(n({ kind: "reveal-night", action: false }), null).text).toBe("Reveal night has come.");
  });
  it("uses the occasion's word for the giver, and names awards", () => {
    const prize = n({ kind: "prize" });
    expect(noticeWords(prize, { title: "T", occasion: "secret-santa" }).text).toContain("your Santa");
    expect(noticeWords(prize, { title: "T", occasion: "birthday" }).text).toContain("your secret giver");
    expect(noticeWords(n({ id: "award:first-round", kind: "award" }), null)).toEqual({ text: "The First round award is ready to claim.", action: "Claim" });
  });
  it("never puts anyone's person in a notice", () => {
    for (const kind of ["open-now", "draw-soon", "exchange-day", "reveal-night", "prize", "started"] as const) expect(noticeWords(n({ kind }), null).text).not.toMatch(/gives? to [A-Z]/);
  });
});

describe("noticePath", () => {
  it("leads awards to the profile and the rest to the round", () => {
    expect(noticePath(n())).toBe("/r/4");
    expect(noticePath(n({ kind: "award", id: "award:spark" }))).toBe("/me");
  });
});

describe("whenWords", () => {
  const now = Math.floor(new Date(2026, 11, 12, 15).getTime() / 1000);
  const at = (d: number, h = 9) => Math.floor(new Date(2026, 11, d, h).getTime() / 1000);
  it("says today, yesterday, the weekday, then the date", () => {
    expect(whenWords(at(12, 1), now)).toBe("today");
    expect(whenWords(at(11, 23), now)).toBe("yesterday");
    expect(whenWords(at(9), now, "en-GB")).toBe("Wed");
    expect(whenWords(at(1), now, "en-GB")).toBe("1 Dec");
  });
});

describe("current", () => {
  it("keeps what asks something and recent news", () => {
    const D = 86_400;
    const now = 100 * D;
    const old = n({ id: "old", action: false, time: now - 31 * D });
    const askOld = n({ id: "ask", action: true, time: now - 90 * D });
    const recent = n({ id: "new", action: false, time: now - 2 * D });
    expect(current([old, askOld, recent], now).map((x) => x.id)).toEqual(["ask", "new"]);
  });
});

describe("seen and announced", () => {
  const a = n({ id: "a" });
  const b = n({ id: "b", action: false });
  const c = n({ id: "c" });
  it("tracks what is new", () => {
    expect(unseen([a, b, c], new Set(["b"])).map((x) => x.id)).toEqual(["a", "c"]);
    expect(toAnnounce([a, b, c], new Set(["c"]), new Set())).toEqual([a]);
    expect(toAnnounce([a, b, c], new Set(), new Set(["a"]))).toEqual([c]);
    expect(keepSeen([a, c], new Set(["a", "gone"]))).toEqual(["a"]);
  });
});
