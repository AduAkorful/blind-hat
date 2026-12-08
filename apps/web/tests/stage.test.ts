import type { ChangeView, MemberView, RoundView } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { circleOf, drawnPhase, hatEvent, opensOf, pairOf, revealsOf, seatsOf, stageOf } from "../src/app/stage.ts";

const T = 1_800_000_000;
const HOST = "g1host";

const member = (addr: string, over: Partial<MemberView> = {}): MemberView => ({
  addr,
  name: addr.slice(2),
  wish: "",
  x: "",
  y: "",
  saltHash: "s",
  salt: "",
  joinPos: 0,
  mixPos: 0,
  done: true,
  owesMix: false,
  out: "",
  asked: false,
  opened: false,
  pieces: "",
  openHeight: 0,
  guess: "",
  card: -1,
  keepsake: "",
  keptName: "",
  keptAt: 0,
  claimed: false,
  ...over,
});

const change = (who: string, step: number, time: number): ChangeView => ({ step, redraws: 0, kind: "join" as ChangeView["kind"], who, before: "", after: "", proof: "", height: step, time });

const round = (over: Partial<RoundView> = {}): RoundView => ({
  id: 7,
  host: HOST,
  occasion: "secret-santa",
  design: "",
  theme: "",
  designPath: "",
  title: "Office",
  rules: "",
  registerBy: T + 86_400,
  drawBy: T + 3 * 86_400,
  exchangeAt: T + 5 * 86_400,
  revealAt: 0,
  starter: 0,
  referrer: "",
  createdAt: T - 100,
  cancelled: false,
  gasPot: 0,
  relayFee: 0,
  detectivePot: 0,
  startedAt: 0,
  roundSeed: "",
  refunded: false,
  phase: "",
  step: 0,
  redraws: 0,
  mixFrom: 0,
  waiting: false,
  want: "",
  lastChange: 0,
  hatHash: "",
  hat: "",
  invited: [],
  links: [],
  requests: [],
  members: [],
  live: [],
  history: [],
  flags: [],
  winners: [],
  prizeFixed: false,
  share: 0,
  ...over,
});

const at = (r: RoundView, me: string | null, link: string | null = null, now = T) => stageOf({ round: r, me, link, now }).kind;

describe("stageOf", () => {
  it("shows a stranger the invitation, or the link's ask", () => {
    const r = round({ links: [{ key: "aa", state: "open" }, { key: "bb", state: "used" }] });
    expect(at(r, null)).toBe("invitation");
    expect(at(r, null, "aa")).toBe("ask");
    expect(at(r, null, "bb")).toBe("link-used");
    expect(at(r, null, "cc")).toBe("link-used");
    expect(at(r, null, "aa", r.registerBy + 1)).toBe("link-used");
  });

  it("follows an invited wallet from joining to its person", () => {
    const me = "g1me";
    expect(at(round({ invited: [{ addr: me, via: "wallet" }] }), me)).toBe("join");
    expect(at(round({ invited: [{ addr: me, via: "wallet" }] }), me, null, T + 2 * 86_400)).toBe("closed");
    expect(at(round({ invited: [{ addr: me, via: "wallet" }], startedAt: T }), me)).toBe("closed");
    expect(at(round({ members: [member(me)] }), me)).toBe("waiting");
    expect(at(round({ members: [member(me)], startedAt: T }), me)).toBe("open");
    expect(at(round({ members: [member(me, { opened: true })], startedAt: T }), me)).toBe("opened");
    expect(at(round({ members: [member(me, { opened: true })], startedAt: T, roundSeed: "ab" }), me)).toBe("drawn");
  });

  it("follows a link joiner through their request", () => {
    const me = "g1me";
    const req = (status: "pending" | "approved" | "declined") => ({ addr: me, name: "Me", link: "aa", status, relayer: "", at: T });
    expect(at(round({ requests: [req("pending")] }), me)).toBe("requested");
    expect(at(round({ requests: [req("declined")] }), me)).toBe("declined");
    // Approval invites the wallet.
    expect(at(round({ requests: [req("approved")], invited: [{ addr: me, via: "link" }] }), me)).toBe("join");
    expect(at(round({ links: [{ key: "aa", state: "open" }] }), me, "aa")).toBe("ask");
  });

  it("covers the ways a card leaves or comes back", () => {
    const me = "g1me";
    for (const why of ["left", "removed", "absent", "cheated"] as const) expect(stageOf({ round: round({ members: [member(me, { out: why })] }), me, link: null, now: T })).toEqual({ kind: "out", why });
    expect(at(round({ members: [member(me, { asked: true })] }), me)).toBe("asked-to-leave");
    expect(stageOf({ round: round({ members: [member(me, { joinPos: -1 })] }), me, link: null, now: T })).toEqual({ kind: "again", why: "wind-back" });
    const redraw = round({ redraws: 1, members: [member(me, { joinPos: -1 }), member("g1b", { owesMix: true })] });
    expect(stageOf({ round: redraw, me, link: null, now: T })).toEqual({ kind: "again", why: "redraw" });
    expect(at(round({ redraws: 1, members: [member(me, { owesMix: true })] }), me)).toBe("mix");
  });

  it("knows the host, a stranger with a wallet and a cancelled round", () => {
    expect(at(round(), HOST)).toBe("host");
    expect(at(round(), "g1other")).toBe("not-invited");
    expect(at(round({ cancelled: true }), "g1other")).toBe("cancelled");
  });
});

describe("seatsOf", () => {
  it("seals a checked card, glows a fresh one and dashes who is not in", () => {
    const r = round({
      members: [member("g1a"), member("g1b"), member("g1c", { joinPos: -1 })],
      invited: [{ addr: "g1d", via: "wallet" }],
      live: [change("g1a", 1, T - 3600), change("g1b", 2, T - 60)],
    });
    const seats = seatsOf(r, "g1a", T, null, 1800);
    expect(seats.map((s) => [s.key, s.state, !!s.you])).toEqual([
      ["g1a", "sealed", true],
      ["g1b", "checking", false],
      ["g1c", "invited", false],
      ["g1d", "invited", false],
    ]);
    // The checking service's verdict wins over the clock.
    const checks = { round: r, checker: null, checks: { changes: [{ step: 2, status: "ok" as const }], opens: [] } };
    expect(seatsOf(r, null, T, checks, 1800)[1]!.state).toBe("sealed");
  });

  it("names an approved link joiner from their request", () => {
    const r = round({ invited: [{ addr: "g1k", via: "link" }], requests: [{ addr: "g1k", name: "Kofi", link: "", status: "approved", relayer: "", at: T }] });
    expect(seatsOf(r, null, T, null, 1800).at(-1)!.name).toBe("Kofi");
  });
});

describe("hatEvent and opensOf", () => {
  it("names a caught cheat, a leaver and a redraw", () => {
    const cheat = round({ members: [member("g1a"), member("g1tom", { out: "cheated", name: "Tom" })], flags: [{ by: "g1x", offender: "g1tom", part: "mix", time: T }], live: [change("g1a", 1, T - 10)] });
    expect(hatEvent(cheat)).toEqual({ kind: "cheat", who: "Tom" });
    const left = round({ members: [member("g1a", { joinPos: -1 }), member("g1k", { out: "left", name: "Kwame" })] });
    expect(hatEvent(left)).toEqual({ kind: "left", who: "Kwame" });
    const redraw = round({ redraws: 1, members: [member("g1a", { owesMix: true }), member("g1y", { out: "absent", name: "Yaw" })] });
    expect(hatEvent(redraw)).toEqual({ kind: "redraw", absent: ["Yaw"] });
    expect(hatEvent(round({ members: [member("g1a")] }))).toBeNull();
  });

  it("counts opens", () => {
    const r = round({ startedAt: T, members: [member("g1a", { opened: true }), member("g1b", { name: "Yaw" }), member("g1c", { out: "left" })] });
    expect(opensOf(r)).toEqual({ opened: 1, total: 2, waitingFor: ["Yaw"] });
  });
});

describe("after the draw", () => {
  const me = "g1me";
  const drawn = (over: Partial<RoundView> = {}, mine: Partial<MemberView> = {}) =>
    round({ startedAt: T, roundSeed: "ab", revealAt: T + 7 * 86_400, members: [member(me, { opened: true, ...mine })], ...over });

  it("moves from your person to the guess, then reveal night", () => {
    const r = drawn();
    const m = r.members[0]!;
    expect(drawnPhase(r, m, r.exchangeAt - 1)).toBe("person");
    expect(drawnPhase(r, m, r.exchangeAt)).toBe("guess");
    expect(drawnPhase(r, m, r.revealAt - 1)).toBe("guess");
    expect(drawnPhase(r, m, r.revealAt)).toBe("reveal");
    expect(drawnPhase(r, { ...m, card: 0 }, r.revealAt)).toBe("night");
    expect(stageOf({ round: r, me, link: null, now: r.exchangeAt })).toEqual({ kind: "drawn", phase: "guess" });
  });

  it("keeps the ornament on exchange day when there is no reveal night", () => {
    const r = drawn({ revealAt: 0 });
    expect(drawnPhase(r, r.members[0]!, r.exchangeAt - 1)).toBe("person");
    expect(drawnPhase(r, r.members[0]!, r.exchangeAt + 30 * 86_400)).toBe("keep");
  });

  it("fills the circle in as cards are revealed", () => {
    const [a, b, c, d] = ["g1a", "g1b", "g1c", "g1d"];
    const r = round({
      members: [member(a!, { card: 2, guess: d! }), member(b!, { card: 0 }), member(c!), member(d!, { card: 1, guess: c! }), member("g1gone", { out: "absent", card: 3 })],
    });
    expect(circleOf(r).map((m) => m?.addr ?? null)).toEqual([b, d, a, null]);
    // a holds card 2: card 1 (d) gave to a; card 3 is not revealed yet.
    expect(pairOf(r, a!)).toEqual({ santa: r.members[3], to: null });
    expect(pairOf(r, b!).santa).toBeNull();
    expect(pairOf(r, c!)).toEqual({ santa: null, to: null });
    expect(revealsOf(r)).toEqual({ revealed: 3, guessed: 2, total: 4 });
  });
});
