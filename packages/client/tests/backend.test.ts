import { type RoundView, type Rpc, testAddress } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { Backend } from "../src/backend.ts";
import type { Config } from "../src/config.ts";
import { Reads } from "../src/reads.ts";
import { memoryVault } from "../src/vault.ts";

const me = testAddress("me");
const service = (rounds: object[]) => new Backend("http://service", async () => ({ ok: true, status: 200, json: async () => rounds }));
const asleep = () => new Backend("http://service", () => new Promise(() => {}), 20);

function reads(backend: Backend): Reads {
  const r = new Reads({ chainId: "dev", realm: "gno.land/r/x/blindhat/v1" } as Config, {} as Rpc, backend, memoryVault());
  r.round = async (id) => ({ id, title: `Hat ${id}`, occasion: "birthday", phase: "open", host: me, members: [], exchangeAt: 0 }) as unknown as RoundView;
  return r;
}

describe("the checking service", () => {
  it("is given up on when it is asleep", async () => {
    await expect(asleep().health()).rejects.toThrow("could not be reached");
  });

  it("does not hide a hat it has not read yet", async () => {
    const r = reads(service([{ id: 1, title: "Hat 1" }]));
    await r.remember(me, 2);
    expect((await r.walletRounds(me)).map((w) => w.id)).toEqual([1, 2]);
  });

  it("leaves the hats this browser knows when it does not answer", async () => {
    const r = reads(asleep());
    await r.remember(me, 2);
    expect((await r.walletRounds(me)).map((w) => w.id)).toEqual([2]);
  });

  it("says when the list may be short because it did not answer", async () => {
    expect((await reads(asleep()).walletRoundViews(me)).serviceDown).toBe(true);
    expect((await reads(service([{ id: 1, title: "Hat 1" }])).walletRoundViews(me)).serviceDown).toBe(false);
  });
});
