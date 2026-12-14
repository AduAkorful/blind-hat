import type { Rpc } from "@blind-hat/chain";
import { testAddress } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { Problem, Unconfirmed, adenaFrom, adenaSigner, flows, sentResult, stoppedSince } from "../src/index.ts";
import { landed } from "../src/adena.ts";

const PKG = "gno.land/r/x/blindhat/v1";
const me = testAddress("anna");
const noWait = async () => {};
const now = () => Math.floor(Date.now() / 1000);
const tx = (over: object = {}) => ({ height: 9, gasUsed: 1n, error: null, log: "", data: "(3 uint64)", events: [{ type: "Create", pkg_path: PKG, attrs: [{ key: "id", value: "3" }] }], ...over });
const rpc = (over: object) => over as unknown as Rpc;

describe("a sent transaction", () => {
  it("is nothing yet, a result, or the chain's refusal", async () => {
    expect(await sentResult(rpc({ tx: async () => null }), "h", PKG)).toBeNull();
    const res = await sentResult(rpc({ tx: async () => tx() }), "h", PKG);
    expect(flows.roundIdOf(res!)).toBe(3);
    expect(flows.roundIdOf({ ...res!, events: [] })).toBe(3);
    await expect(sentResult(rpc({ tx: async () => tx({ error: "failed", log: "panic: no" }) }), "h", PKG)).rejects.toBeInstanceOf(Problem);
  });

  it("is looked for again while a node does not answer, and a refusal ends the wait", async () => {
    let n = 0;
    const flaky = rpc({ tx: async () => (++n < 3 ? Promise.reject(new Error("down")) : tx()) });
    expect((await landed(flaky, "h", PKG, noWait)).hash).toBe("h");
    await expect(landed(rpc({ tx: async () => tx({ error: "failed" }) }), "h", PKG, noWait)).rejects.toMatchObject({ kind: "refused" });
  });
});

describe("stoppedSince", () => {
  it("needs an old block and no new one after it", async () => {
    const blocks = (...b: { height: number; time: number }[]) => rpc({ latest: async () => b.shift()! });
    expect(await stoppedSince(blocks({ height: 5, time: now() }), noWait)).toBeNull();
    expect(await stoppedSince(blocks({ height: 5, time: 1000 }, { height: 5, time: 1000 }), noWait)).toBe(1000);
    // An old time and a moving chain: this computer's clock is wrong.
    expect(await stoppedSince(blocks({ height: 5, time: 1000 }, { height: 6, time: 1005 }), noWait)).toBeNull();
  });
});

describe("adenaSigner", () => {
  it("tells the hash before waiting for the block", async () => {
    const ok = { status: "success", code: 0, message: "" };
    const client = adenaFrom({
      AddEstablish: async () => ({ ...ok, type: "CONNECTION_SUCCESS" }),
      GetAccount: async () => ({ ...ok, type: "GET_ACCOUNT", data: { address: me, chainId: "onyx-1" } }),
      DoContract: async () => ({ ...ok, type: "TRANSACTION_SUCCESS", data: { hash: "abc" } }),
      SwitchNetwork: async () => ({ ...ok, type: "SWITCH_NETWORK_SUCCESS" }),
    })!;
    const seen: string[] = [];
    const chain = rpc({ latest: async () => ({ height: 1, time: now() }), tx: async () => (seen.push("looked"), tx()) });
    await adenaSigner(client, chain, "onyx-1", me).call({ pkg: PKG, func: "Create", args: [], onSent: (h) => seen.push(h) });
    expect(seen).toEqual(["abc", "looked"]);
    expect(new Unconfirmed("abc").hash).toBe("abc");
  });
});
