import { type MemberView, type RoundView, testAddress } from "@blind-hat/chain";
import { REALM_TIMING } from "@blind-hat/client";
import { describe, expect, it } from "vitest";
import {
  DATE_STEPS,
  dayAt,
  daysOf,
  datesProblem,
  moveDate,
  defaultDates,
  draftFrom,
  draftProblem,
  fromLocalInput,
  gnotText,
  invitees,
  newDraft,
  newRoundOf,
  parseGnot,
  peopleOf,
  readSaved,
  rulesOf,
  splitRules,
  toLocalInput,
  walletsOf,
} from "../src/app/draft.ts";

const NOW = Math.floor(new Date(2026, 11, 8, 10, 30).getTime() / 1000);
const HOST = testAddress("host");
const A = testAddress("a");
const B = testAddress("b");
const C = testAddress("c");

describe("dates", () => {
  it("defaults to a week apart, at set hours", () => {
    const d = defaultDates(NOW);
    expect(d.registerBy).toBe(dayAt(NOW, 7, 18));
    expect(new Date(d.registerBy * 1000).getHours()).toBe(18);
    expect(d.drawBy - d.registerBy).toBeGreaterThanOrEqual(7 * 86_400 - 3600);
    expect(new Date(d.exchangeAt * 1000).getHours()).toBe(12);
    expect(d.revealAt).toBeGreaterThan(d.exchangeAt);
  });

  it("round-trips through a datetime-local value", () => {
    const at = dayAt(NOW, 3, 18);
    expect(fromLocalInput(toLocalInput(at))).toBe(at);
    expect(fromLocalInput("")).toBeNull();
    expect(fromLocalInput("tomorrow")).toBeNull();
  });
});

describe("moving a date", () => {
  const base = defaultDates(NOW);
  const gaps = (d: typeof base) => DATE_STEPS.map((x) => daysOf(d, x.key, NOW, REALM_TIMING));
  const fine = (d: typeof base) => datesProblem({ ...d, reveal: true }, NOW, REALM_TIMING);

  it("reads the defaults as a week each", () => expect(gaps(base)).toEqual([7, 7, 7, 7]));

  it("keeps every pair of choices in order", () => {
    for (const a of DATE_STEPS)
      for (const n of a.days)
        for (const b of DATE_STEPS)
          for (const m of b.days) {
            const d = moveDate(moveDate(base, a.key, { days: n }, NOW, REALM_TIMING), b.key, { days: m }, NOW, REALM_TIMING);
            expect(fine(d)).toBeNull();
            expect(daysOf(d, b.key, NOW, REALM_TIMING)).toBe(m);
          }
  });

  it("carries the later dates along at the same distance", () => {
    expect(gaps(moveDate(base, "registerBy", { days: 3 }, NOW, REALM_TIMING))).toEqual([3, 7, 7, 7]);
  });

  it("leaves a later date picked by hand where it is while it still fits", () => {
    const at = dayAt(NOW, 24, 15);
    const d = moveDate(base, "exchangeAt", { at }, NOW, REALM_TIMING);
    expect(moveDate(d, "registerBy", { days: 3 }, NOW, REALM_TIMING).exchangeAt).toBe(at);
    expect(moveDate(d, "registerBy", { days: 30 }, NOW, REALM_TIMING).exchangeAt).toBeGreaterThan(at);
  });

  it("brings the earlier dates forward for a near exchange day", () => {
    const at = dayAt(NOW, 5, 15);
    const d = moveDate(base, "exchangeAt", { at }, NOW, REALM_TIMING);
    expect(d.exchangeAt).toBe(at);
    expect(fine(d)).toBeNull();
  });

  it("leaves a full day to open after names close late in the evening", () => {
    const d = moveDate(moveDate(base, "registerBy", { at: dayAt(NOW, 7, 23) }, NOW, REALM_TIMING), "drawBy", { days: 1 }, NOW, REALM_TIMING);
    expect(fine(d)).toBeNull();
  });
});

describe("amounts", () => {
  it("reads GNOT as typed", () => {
    expect(parseGnot("0.5")).toBe(500_000n);
    expect(parseGnot(" 2 ")).toBe(2_000_000n);
    expect(parseGnot("1.25 GNOT")).toBe(1_250_000n);
    expect(parseGnot(".5")).toBe(500_000n);
    expect(parseGnot("")).toBe(0n);
    expect(parseGnot("0.0000001")).toBeNull();
    expect(parseGnot("-1")).toBeNull();
    expect(parseGnot("1,5")).toBeNull();
    expect(parseGnot("abc")).toBeNull();
  });

  it("writes ugnot back as an amount to type", () => {
    expect(gnotText(500_000n)).toBe("0.5");
    expect(gnotText(2_000_000n)).toBe("2");
    expect(gnotText(1_250_001n)).toBe("1.250001");
  });
});

describe("people", () => {
  it("splits pasted addresses and drops repeats", () => {
    expect(walletsOf(`${A}\n${B}, ${A}  nonsense`)).toEqual({ valid: [A, B], bad: ["nonsense"] });
  });

  it("adds the host when they put themselves in", () => {
    const d = { ...newDraft(NOW, "secret-santa"), wallets: `${A}\n${B}`, links: 2 };
    expect(invitees(d, HOST)).toEqual([HOST, A, B]);
    expect(invitees({ ...d, me: false }, HOST)).toEqual([A, B]);
    expect(invitees(d, null)).toEqual([A, B]);
    expect(invitees({ ...d, wallets: `${HOST}\n${A}` }, HOST)).toEqual([HOST, A]);
    expect(peopleOf(d, HOST)).toBe(5);
  });
});

describe("budget and rules", () => {
  it("puts the budget on the first line and takes it back out", () => {
    expect(rulesOf({ budget: " 200 ", rules: "Wrap it.\n" })).toBe("Budget: 200\nWrap it.");
    expect(rulesOf({ budget: "", rules: "Wrap it." })).toBe("Wrap it.");
    expect(rulesOf({ budget: "200", rules: "" })).toBe("Budget: 200");
    expect(splitRules("Budget: 200\nWrap it.")).toEqual({ budget: "200", rules: "Wrap it." });
    expect(splitRules("Wrap it.")).toEqual({ budget: "", rules: "Wrap it." });
  });
});

describe("draftProblem", () => {
  const ok = { ...newDraft(NOW, "secret-santa"), title: "Office", wallets: [A, B, C].join("\n") };

  it("passes a complete draft", () => {
    for (const step of ["round", "people", "pots"] as const) expect(draftProblem(ok, step, NOW, HOST, REALM_TIMING), step).toBeNull();
  });

  it("asks for a name and dates in order", () => {
    expect(draftProblem({ ...ok, occasion: "" }, "round", NOW, HOST, REALM_TIMING)).toMatch(/occasion/);
    expect(draftProblem({ ...ok, title: " " }, "round", NOW, HOST, REALM_TIMING)).toMatch(/name/);
    expect(draftProblem({ ...ok, registerBy: NOW - 1 }, "round", NOW, HOST, REALM_TIMING)).toMatch(/future/);
    expect(draftProblem({ ...ok, drawBy: ok.registerBy + 3600 }, "round", NOW, HOST, REALM_TIMING)).toMatch(/a day/);
    expect(draftProblem({ ...ok, drawBy: ok.registerBy - 3600 }, "round", NOW, HOST, REALM_TIMING)).toBe("“Open your card by” comes after “Names in by”.");
    expect(draftProblem({ ...ok, exchangeAt: ok.drawBy - 1 }, "round", NOW, HOST, REALM_TIMING)).toMatch(/Exchange/);
    expect(draftProblem({ ...ok, revealAt: ok.exchangeAt - 1 }, "round", NOW, HOST, REALM_TIMING)).toMatch(/Reveal/);
    // With reveal night off, its date no longer matters.
    expect(draftProblem({ ...ok, reveal: false, revealAt: 0 }, "round", NOW, HOST, REALM_TIMING)).toBeNull();
  });

  it("needs four people and real addresses", () => {
    expect(draftProblem({ ...ok, me: false }, "people", NOW, HOST, REALM_TIMING)).toMatch(/at least 4/);
    expect(draftProblem({ ...ok, me: false, links: 1 }, "people", NOW, HOST, REALM_TIMING)).toBeNull();
    expect(draftProblem({ ...ok, wallets: `${A}\ng1nope` }, "people", NOW, HOST, REALM_TIMING)).toMatch(/g1nope/);
  });

  it("refuses amounts it can't read", () => {
    expect(draftProblem({ ...ok, starter: "lots" }, "pots", NOW, HOST, REALM_TIMING)).toMatch(/fees/);
    expect(draftProblem({ ...ok, detective: "1,5" }, "pots", NOW, HOST, REALM_TIMING)).toMatch(/Detective/);
  });
});

describe("readSaved", () => {
  it("reads back what was saved and refuses anything else", () => {
    const draft = { ...newDraft(NOW, "secret-santa"), title: "Office", links: 2 };
    expect(readSaved(JSON.stringify({ draft, made: null }))).toEqual({ draft, made: null, sent: null });
    const sent = { what: "round", hash: "aGFzaA==", height: 12 };
    expect(readSaved(JSON.stringify({ draft, made: null, sent }))?.sent).toEqual(sent);
    // A damaged record of a sent step is dropped, and the draft kept.
    expect(readSaved(JSON.stringify({ draft, made: null, sent: { ...sent, hash: "" } }))).toEqual({ draft, made: null, sent: null });
    expect(readSaved(JSON.stringify({ draft, made: 7 }))?.made).toBe(7);
    expect(readSaved(null)).toBeNull();
    expect(readSaved("{")).toBeNull();
    expect(readSaved(JSON.stringify({ draft, made: -1 }))).toBeNull();
    expect(readSaved(JSON.stringify({ draft: { ...draft, links: "2" }, made: null }))).toBeNull();
    const { title: _, ...noTitle } = draft;
    expect(readSaved(JSON.stringify({ draft: noTitle, made: null }))).toBeNull();
  });
});

describe("newRoundOf", () => {
  it("sends no Detective pot and no reveal night when reveal night is off", () => {
    const d = { ...newDraft(NOW, "secret-santa"), title: " Office ", budget: "200", detective: "3" };
    const on = newRoundOf(d, 2_000_000n);
    expect(on).toMatchObject({ title: "Office", rules: "Budget: 200", starter: 500_000n, gasPot: 2_000_000n, detective: 3_000_000n, revealAt: d.revealAt });
    const off = newRoundOf({ ...d, reveal: false }, 2_000_000n);
    expect(off.revealAt).toBe(0);
    expect(off.detective).toBe(0n);
  });
});

describe("draftFrom", () => {
  const m = (addr: string, out = ""): MemberView => ({ addr, out }) as MemberView;
  const old = {
    occasion: "birthday",
    design: "birthday-2026",
    theme: "night",
    title: "Ama turns 30",
    rules: "Budget: 50\nNo socks.",
    revealAt: 1,
    starter: 400_000,
    host: HOST,
    members: [m(HOST), m(A), m(B, "absent"), m(C)],
  } as unknown as RoundView;

  it("keeps the round and the people who stayed, with new dates", () => {
    const d = draftFrom(old, NOW);
    expect(d).toMatchObject({ occasion: "birthday", design: "birthday-2026", theme: "night", title: "Ama turns 30", budget: "50", rules: "No socks.", reveal: true, me: true, starter: "0.4", links: 0 });
    expect(walletsOf(d.wallets).valid).toEqual([A, C]);
    expect(d.registerBy).toBe(defaultDates(NOW).registerBy);
  });

  it("starts the hat for whoever runs it again, keeping the old host as a guest", () => {
    const d = draftFrom(old, NOW, A);
    expect(walletsOf(d.wallets).valid).toEqual([HOST, C]);
    expect(d.me).toBe(true);
    // A member who was out of the old round is the host of the new one and not in the hat.
    const stranger = draftFrom({ ...old, host: HOST, members: [m(HOST), m(A)] } as unknown as RoundView, NOW, C);
    expect(stranger.me).toBe(false);
    expect(walletsOf(stranger.wallets).valid).toEqual([HOST, A]);
  });

  it("keeps everyone invited to a cancelled round", () => {
    const cancelled = { ...old, cancelled: true, members: [m(A)], invited: [{ addr: HOST, via: "wallet" }, { addr: A, via: "wallet" }, { addr: B, via: "link" }] } as unknown as RoundView;
    const d = draftFrom(cancelled, NOW);
    expect(walletsOf(d.wallets).valid).toEqual([A, B]);
    expect(d.me).toBe(true);
  });
});
