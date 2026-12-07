import { decodeHat, encodeHat, encodePoint, hatHash, publicKeys } from "@blind-hat/crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { describe, expect, it } from "vitest";
import {
  type ChangeView,
  type MemberView,
  type RoundView,
  type TxSource,
  checkChange,
  checkOpen,
  checkRound,
  emptyHatBytes,
  hatHashBytes,
  reportClean,
  testAddress,
} from "../src/index.ts";
import {
  type Change,
  type Open,
  type Round,
  anna,
  annaMix,
  badBenMix,
  badBenMixRound,
  badCard,
  badLeave,
  badLock,
  badLockK,
  badMix,
  badMixRound,
  badPieceK,
  badUnlockK,
  ben,
  cheat,
  cleo,
  gus,
  gusAgain,
  hugo,
  hugoOpen,
  main,
  mainJoins,
  mainLeave,
  mainMixes,
  mainNames,
  opens,
} from "../scripts/rounds.ts";

// The rounds from the realm fixtures, built with the real crypto. Each cheat
// here is one the realm tests show a flag upholds; the checker must name the
// same part and index.

const view = (r: Round, c: Change): ChangeView => ({
  step: c.step,
  redraws: c.redraws,
  kind: c.kind,
  who: testAddress(c.who),
  before: hatHashBytes(r.ref, c.beforeBytes),
  after: hatHashBytes(r.ref, c.hatBytes),
  proof: bytesToHex(sha256(c.proof)),
  height: 0,
  time: 0,
});
const lockKey = (r: Round, who: string): Uint8Array => encodePoint(publicKeys(r.keys(who)).Y);
const check = (r: Round, c: Change) => checkChange(r.ref, view(r, c), c.beforeBytes, c.proof, c.hatBytes, c.kind === "leave" ? lockKey(r, c.who) : undefined);

describe("hat hashes", () => {
  it("hashes bytes as the realm does", () => {
    for (const c of [...mainJoins, ...mainMixes, mainLeave]) {
      expect(hatHashBytes(main.ref, c.hatBytes)).toBe(bytesToHex(hatHash(main.ref, decodeHat(c.hatBytes))));
    }
  });
  it("starts every round from the empty hat", () => {
    expect(mainJoins[0]!.beforeBytes).toEqual(emptyHatBytes());
  });
  it("hashes a hat whose card is off the curve", () => {
    expect(() => decodeHat(badCard.hatBytes)).toThrow();
    expect(hatHashBytes(cheat.ref, badCard.hatBytes)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("checkChange", () => {
  it("passes every honest change", () => {
    for (const c of [...mainJoins, mainLeave, ...mainMixes]) expect(check(main, c), `${c.kind} by ${c.who}`).toBeNull();
    for (const c of [anna, ben, cleo, gus, gusAgain, hugo, annaMix]) expect(check(cheat, c), `${c.kind} by ${c.who}`).toBeNull();
  });
  it("finds a bad lock", () => {
    expect(check(cheat, badLock)).toMatchObject({ kind: "flag", part: "lock", k: badLockK });
  });
  it("finds the first bad mix round of a join", () => {
    expect(check(cheat, badMix)).toMatchObject({ kind: "flag", part: "mix", k: badMixRound });
  });
  it("finds a malformed hat", () => {
    expect(check(cheat, badCard)).toMatchObject({ kind: "flag", part: "hat", k: 0 });
  });
  it("finds a bad unlock", () => {
    expect(check(cheat, badLeave)).toMatchObject({ kind: "flag", part: "unlock", k: badUnlockK });
  });
  it("finds the first bad round of a mix", () => {
    expect(check(cheat, badBenMix)).toMatchObject({ kind: "flag", part: "mix", k: badBenMixRound });
  });
  it("finds a leave whose cards are not where its unlocks put them", () => {
    // frank's honest leave, with two cards of the hat it made swapped: every
    // unlock holds, but the realm's unlock check compares the card's place too.
    const h = decodeHat(mainLeave.hatBytes);
    const swapped = encodeHat({ ...h, cards: [h.cards[1]!, h.cards[0]!, ...h.cards.slice(2)] });
    const c = { ...mainLeave, hatBytes: swapped };
    expect(checkChange(main.ref, view(main, c), c.beforeBytes, c.proof, swapped, lockKey(main, "frank"))).toMatchObject({ kind: "flag", part: "unlock" });
  });
});

describe("checkOpen", () => {
  it("passes honest pieces", () => {
    const hat = encodeHat(main.hat);
    for (const o of opens) expect(checkOpen(main.ref, main, hat, testAddress(o.who), lockKey(main, o.who), o.pieces)).toBeNull();
  });
  it("finds a bad piece", () => {
    // hugo opened right after joining, before the redraw.
    const at = { step: hugo.step + 1, redraws: hugo.redraws };
    expect(checkOpen(cheat.ref, at, hugo.hatBytes, testAddress("hugo"), lockKey(cheat, "hugo"), hugoOpen.pieces)).toMatchObject({ kind: "flagOpen", k: badPieceK });
  });
});

/** A round view with just what checkRound reads. */
function roundView(r: Round, history: Change[], live: Change[], members: string[], opened: Open[] = []): RoundView {
  const openedBy = new Map(opened.map((o) => [o.who, o]));
  const ms = members.map(
    (n): MemberView =>
      ({
        addr: testAddress(n),
        y: bytesToHex(lockKey(r, n)),
        out: "",
        opened: openedBy.has(n),
        pieces: openedBy.has(n) ? bytesToHex(sha256(openedBy.get(n)!.pieces)) : "",
        openHeight: 0,
      }) as MemberView,
  );
  return {
    id: Number(r.ref.round),
    step: r.step,
    redraws: r.redraws,
    startedAt: opened.length > 0 ? 1 : 0,
    waiting: false,
    want: "",
    hat: Buffer.from(encodeHat(r.hat)).toString("base64"),
    members: ms,
    history: history.map((c) => view(r, c)),
    live: live.map((c) => view(r, c)),
  } as unknown as RoundView;
}

/** Serves the changes and pieces from memory, counting fetches. */
function memorySource(changes: Change[], opened: Open[] = []): TxSource & { fetched: number } {
  const src = {
    fetched: 0,
    change: async (c: ChangeView) => {
      src.fetched++;
      const found = changes.find((x) => x.step === c.step && testAddress(x.who) === c.who);
      if (!found) throw new Error(`no change at step ${c.step}`);
      return { hat: found.hatBytes, proof: found.proof };
    },
    open: async (m: MemberView) => {
      const o = opened.find((x) => testAddress(x.who) === m.addr);
      if (!o) throw new Error("no open");
      return { pieces: o.pieces };
    },
  };
  return src;
}

describe("checkRound", () => {
  it("checks the honest round clean, Opens included", async () => {
    const four = mainNames.slice(0, 4);
    const history = [...mainJoins, mainLeave, ...mainMixes];
    const live = [...mainJoins.slice(0, 4), ...mainMixes];
    const round = roundView(main, history, live, four, opens);
    const report = await checkRound(main.ref, round, memorySource(history, opens));
    expect(report.changes.map((c) => c.error ?? null)).toEqual(live.map(() => null));
    expect(report.opens).toHaveLength(4);
    expect(reportClean(report)).toBe(true);
  });
  it("finds the bad mix in the cheat round's final hat", async () => {
    const history = [anna, badLock, badMix, badCard, ben, cleo, gus, badLeave, gusAgain, hugo, annaMix, badBenMix];
    const live = [anna, ben, gusAgain, annaMix, badBenMix];
    const round = roundView(cheat, history, live, ["anna", "ben", "gus"]);
    const report = await checkRound(cheat.ref, round, memorySource(history));
    const found = report.changes.filter((c) => c.finding || c.error);
    expect(found).toHaveLength(1);
    expect(found[0]!.change.step).toBe(badBenMix.step);
    expect(found[0]!.finding).toMatchObject({ kind: "flag", part: "mix", k: badBenMixRound });
    expect(found[0]!.evidence?.after).toEqual(badBenMix.hatBytes);
    expect(reportClean(report)).toBe(false);
  });
});
