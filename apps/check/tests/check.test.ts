import { type ChangeView, type MemberView, type RoundReport, TEST1, flagCall, realmPath } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { UsageError, parseArgs } from "../src/args.ts";
import { exitCode, gnokeyLine, line, summary, toJson } from "../src/report.ts";

describe("parseArgs", () => {
  it("defaults to gnodev's test1 deployment", () => {
    expect(parseArgs(["7"])).toEqual({
      round: 7,
      network: "local",
      rpc: "http://127.0.0.1:26657",
      chainId: "dev",
      realm: realmPath(TEST1),
      evidence: "blindhat-evidence-7",
      json: false,
    });
  });
  it("takes options in any order", () => {
    const o = parseArgs(["--json", "--rpc", "http://127.0.0.1:26757", "12", "--evidence", "out"])!;
    expect([o.round, o.rpc, o.evidence, o.json]).toEqual([12, "http://127.0.0.1:26757", "out", true]);
  });
  it("needs a realm off the local chain", () => {
    expect(() => parseArgs(["1", "--network", "onyx"])).toThrow(UsageError);
    expect(parseArgs(["1", "--network", "onyx", "--realm", realmPath(TEST1)])!.chainId).toBe("onyx-1");
  });
  it("refuses bad input", () => {
    for (const argv of [[], ["0"], ["x"], ["1", "2"], ["1", "--nope"], ["1", "--rpc"], ["1", "--realm", "gno.land/r/demo/x"], ["1", "--rpc", "ftp://x"], ["1", "--network", "mars"]]) {
      expect(() => parseArgs(argv), argv.join(" ")).toThrow(UsageError);
    }
  });
  it("shows help", () => {
    expect(parseArgs(["1", "--help"])).toBeNull();
  });
});

const who = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5";
const change = (step: number, kind: ChangeView["kind"]): ChangeView => ({ step, redraws: 0, kind, who, before: "", after: "", proof: "", height: 5, time: 0 });
const bytes = (n: number, v: number) => new Uint8Array(n).fill(v);

function report(): RoundReport {
  return {
    round: { id: 3, phase: "registration", waiting: false } as RoundReport["round"],
    changes: [
      { change: change(0, "join"), finding: null, ms: 2100 },
      {
        change: change(1, "mix"),
        finding: { kind: "flag", part: "mix", k: 9, why: "mix round 9 does not hold" },
        ms: 900,
        evidence: { before: bytes(200, 1), proof: bytes(300, 2), after: bytes(200, 3) },
      },
    ],
    opens: [{ member: { addr: who } as MemberView, finding: null, ms: 50, error: "no Open found" }],
  };
}

describe("report", () => {
  it("prints one line per check", () => {
    const r = report();
    expect(line(r.changes[0]!)).toBe(`step 0    join  ${who}  ok  (2.1 s)`);
    expect(line(r.changes[1]!)).toContain("FAIL  mix round 9 does not hold");
    expect(line(r.opens[0]!)).toContain("ERROR no Open found");
    expect(summary(r)).toBe("round 3 (registration): 2 changes and 1 opens checked; 1 failed; 1 could not be checked");
  });
  it("exits 1 on a finding, 2 on an error, 0 when clean", () => {
    const r = report();
    expect(exitCode(r)).toBe(1);
    r.changes[1]!.finding = null;
    expect(exitCode(r)).toBe(2);
    r.opens = [];
    expect(exitCode(r)).toBe(0);
  });
  it("builds the Flag call and a gnokey line that reads the long arguments from files", () => {
    const r = report();
    const call = flagCall(r.round.id, r.changes[1]!)!;
    expect(call.func).toBe("Flag");
    expect(call.args.slice(0, 4)).toEqual(["3", "1", "mix", "9"]);
    const l = gnokeyLine(call, { realm: realmPath(TEST1), rpc: "http://127.0.0.1:26657", chainId: "dev", dir: "ev", prefix: "step-1", feeUgnot: 1_000_000n });
    expect(l.files.map((f) => f.name)).toEqual(["step-1-arg4.b64", "step-1-arg5.b64", "step-1-arg6.b64"]);
    expect(l.files[1]!.text).toBe(call.args[5]);
    expect(l.command).toContain(`-args "$(cat ev/step-1-arg5.b64)"`);
    expect(l.command).toContain("-args mix");
    expect(l.command).toContain("-gas-fee 1000000ugnot");
    expect(flagCall(r.round.id, r.changes[0]!)).toBeNull();
  });
  it("puts the call arguments in the JSON", () => {
    const j = toJson(report()) as { clean: boolean; changes: { call: { args: string[] } | null }[] };
    expect(j.clean).toBe(false);
    expect(j.changes[1]!.call!.args[2]).toBe("mix");
    expect(j.changes[0]!.call).toBeNull();
  });
});
