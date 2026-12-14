import { ChainError, type RoundView, type SessionAccount, TEST1, testAddress } from "@blind-hat/chain";
import { newLinkKey } from "@blind-hat/crypto";
import { designs } from "@blind-hat/ornament";
import { describe, expect, it } from "vitest";
import {
  Problem,
  allowPath,
  asProblem,
  chainSentence,
  dailyCap,
  judgeSession,
  linkUrl,
  makeConfig,
  newRoundSecret,
  nextSalt,
  noRedrawChance,
  parseInput,
  parseLink,
  potPreview,
  recoveryCode,
  redrawRiskLine,
  restoreFromCode,
  roundCalendar,
  saltFor,
  saltIndex,
  secretsOf,
  shareText,
  treeShareText,
  awardShareText,
  timingFrom,
} from "../src/index.ts";
import { bytesToHex, sha256 } from "./util.ts";

const at = { chainId: "dev", realm: "gno.land/r/x/blindhat/v1", round: 7, wallet: testAddress("anna") };

describe("secrets", () => {
  it("round-trips the recovery code and refuses a typo or another round", () => {
    const s = newRoundSecret(at, 1);
    const code = recoveryCode(s);
    expect(code).toMatch(/^BH1(-[0-9A-Z]{1,4})+$/);
    expect(restoreFromCode(code, at).seed).toBe(s.seed);
    // Case, spaces and O/I/L for 0/1/1 do not matter.
    const loose = code.toLowerCase().replace(/-/g, " ").replace(/0/g, "o").replace(/1/g, "l");
    expect(restoreFromCode(loose, at).seed).toBe(s.seed);
    const body = code.slice(4);
    const swapped = `BH1-${body[1]}${body[0]}${body.slice(2)}`;
    if (swapped !== code) expect(() => restoreFromCode(swapped, at)).toThrow(Problem);
    expect(() => restoreFromCode(code, { ...at, round: 8 })).toThrow(/another round or wallet/);
    expect(() => restoreFromCode("BH1-ABCD", at)).toThrow(/not complete/);
  });

  it("derives the same keys and a fresh salt for each commitment", () => {
    const s = newRoundSecret(at, 1);
    expect(secretsOf(s)).toEqual(secretsOf(restoreFromCode(recoveryCode(s), at)));
    const first = nextSalt(s, "");
    const h0 = bytesToHex(sha256(first));
    expect(saltIndex(s, h0)).toBe(0);
    const second = nextSalt(s, h0);
    expect(saltIndex(s, bytesToHex(sha256(second)))).toBe(1);
    expect(saltFor(s, "00".repeat(32))).toBeNull();
  });
});

describe("session keys", () => {
  const realm = "gno.land/r/x/blindhat/v1";
  const account = (o: Partial<SessionAccount> = {}): SessionAccount => ({
    accountNumber: 1n,
    sequence: 0n,
    expiresAt: 0,
    spendLimit: 1_000_000n,
    spendUsed: 0n,
    spendPeriod: 86_400,
    spendReset: 1000,
    allowPaths: [allowPath(realm)],
    ...o,
  });

  it("judges what the key may sign", () => {
    expect(judgeSession(null, realm, 2000, 1n).state).toBe("missing");
    expect(judgeSession(account({ expiresAt: 1500 }), realm, 2000, 1n).state).toBe("expired");
    expect(judgeSession(account({ allowPaths: ["vm/exec:gno.land/r/other"] }), realm, 2000, 1n).state).toBe("elsewhere");
    expect(judgeSession(account({ spendUsed: 999_999n }), realm, 2000, 10n)).toEqual({ state: "spent", resetsAt: 87_400 });
    // A new period gives the whole allowance back.
    const fresh = judgeSession(account({ spendUsed: 999_999n }), realm, 90_000, 10n);
    expect(fresh.state === "ready" && fresh.left).toBe(1_000_000n);
  });

  it("caps a day at the measured gas plus storage", () => {
    // At Onyx's price of 1 ugnot per 1,000 gas: 400M gas is 400,000 ugnot, 8,000 bytes 800,000.
    expect(dailyCap({ gas: 1000n, ugnot: 1n })).toBe(1_200_000n);
  });

  it("puts the chain's session refusals in plain words", () => {
    expect(chainSentence("unknown session key")).toMatch(/not registered/);
    expect(chainSentence("msg 0: panic: Registration has closed.\nstack…")).toBe("Registration has closed.");
  });

  it("names a revoked session key so a quick call can fall back to the wallet", () => {
    // send.ts refuses before signing when the session account is gone, as after a revoke.
    const revoked = asProblem(new ChainError("This session key is not registered for this wallet.", "unknown session"));
    expect(revoked.message).toMatch(/^This browser's signing key/);
    expect(asProblem(new ChainError("simulate failed", "msg 0: panic: Registration has closed.\nstack")).message).toBe("Registration has closed.");
  });
});

describe("links", () => {
  it("carries the link key in the fragment and reads it back", () => {
    const k = newLinkKey();
    const url = linkUrl("https://app.test/", 12, k);
    expect(url.startsWith("https://app.test/r/12#k=")).toBe(true);
    const p = parseLink(url)!;
    expect(p.round).toBe(12);
    expect(p.key!.publicKey).toEqual(k.publicKey);
    expect(parseLink("/r/12")).toEqual({ round: 12, key: null });
    expect(parseLink("/nope")).toBeNull();
    expect(() => parseLink("/r/12#k=abc")).toThrow(/damaged/);
  });

  it("configures the local network with gnodev's test1 realm", () => {
    expect(makeConfig().realm).toBe(`gno.land/r/${TEST1}/blindhat/v1`);
    expect(() => makeConfig({ network: "onyx" })).toThrow(/publisher/);
  });
});

describe("pictures", () => {
  it("reads a qeval Input and draws what the design draws", () => {
    const seed = "AB".repeat(32);
    const q =
      `(struct{(slice[0x${seed}] []uint8),(slice[0x${"cd".repeat(32)}] []uint8),("Ama \\"A\\"" string),("secret-santa" string),` +
      `("secret-santa-2026" string),( string),( string),("Office" string),(slice[(struct{("detective" string)} ornament.Charm)] []ornament.Charm),` +
      `(slice[(struct{("rounds" string),(3 int)} ornament.Fact)] []ornament.Fact),(false bool)} ornament.Input)`;
    const input = parseInput(q);
    expect(input.name).toBe('Ama "A"');
    expect(input.theme).toBe("");
    expect(input.charms).toEqual(["detective"]);
    expect(input.facts).toEqual([{ key: "rounds", value: 3 }]);
    expect(input.seed[0]).toBe(0xab);
    expect(designs.get(input.design)!.render(input)).toMatch(/^<svg/);
  });
});

describe("small pieces", () => {
  const r = {
    id: 3,
    title: "Office, party; 2026",
    registerBy: 1_800_000_000,
    drawBy: 1_800_100_000,
    exchangeAt: 1_800_200_000,
    revealAt: 0,
    members: [
      { name: "Ama", out: "" },
      { name: "Kojo", out: "" },
      { name: "Gone", out: "left" },
    ],
  } as unknown as RoundView;

  it("writes a calendar with the round's dates and escaped text", () => {
    const ics = roundCalendar(r, "https://app.test/r/3", 1_799_000_000);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(ics).toContain("SUMMARY:Office\\, party\\; 2026: Exchange day");
    expect(ics).toContain("DTSTART:20270115T080000Z");
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("never names anyone in share text", () => {
    for (const kind of ["invite", "joined", "drawn", "keepsake", "detective"] as const) {
      const t = shareText(kind, r, "https://app.test/r/3");
      for (const m of r.members) expect(t).not.toContain(m.name);
    }
    expect(shareText("joined", r, "u")).toContain("2 of us");
    expect(shareText("detective", r, "u")).toContain("my secret giver");
    expect(shareText("detective", r, "u", "Santa")).toContain("my Santa");
  });

  it("words a tree and an award share without naming anyone", () => {
    expect(treeShareText(3, "https://x")).toBe("My keepsakes on Blind Hat: 3 from gift draws nobody could peek at. https://x");
    expect(treeShareText(1, "u")).toContain("1 from gift draws");
    expect(awardShareText("Detective", "u")).toBe("I earned the Detective award on Blind Hat. u");
  });

  it("previews the pots and the redraw risk", () => {
    const p = potPreview({ members: 10, starter: 500_000n, links: 2, relayFee: 60_000n, detective: 3_000_000n });
    expect(p.gasPot).toBe(5_120_000n);
    expect(p.total).toBe(8_120_000n);
    expect(p.shares).toEqual([
      { winners: 1, each: 3_000_000n },
      { winners: 3, each: 1_000_000n },
      { winners: 10, each: 300_000n },
    ]);
    // Design §3.7: 74% at 30 people and 37% at 100 for a 1% miss.
    expect(Math.round(noRedrawChance(30, 0.01) * 100)).toBe(74);
    expect(Math.round(noRedrawChance(100, 0.01) * 100)).toBe(37);
    expect(redrawRiskLine(30)).toContain("74%");
  });
});

describe("timingFrom", () => {
  it("reads a test realm's cut waiting times and ignores the rest", () => {
    expect(timingFrom("checkWindow=0, drawLead=0,prizeAfter=10")).toEqual({ checkWindow: 0, drawLead: 0, prizeAfter: 10 });
    expect(timingFrom("checkWindow=-1,other=5,drawLead=x")).toEqual({});
    expect(timingFrom(undefined)).toEqual({});
  });
});
