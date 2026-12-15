import { type RoundView, type Rpc, MSG_CALL, encodeTx, hashHex, recentRounds, testAddress } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { type Config, type NewRound, Reads, earlierHat, earlierInvitations, flows, memoryVault } from "../src/index.ts";

const PKG = "gno.land/r/x/blindhat/v1";
const me = testAddress("anna");
const other = testAddress("ben");
const hat: NewRound = { occasion: "secret-santa", theme: "mono", title: "Anna's hat!", rules: "Budget: 20", registerBy: 10, drawBy: 20, exchangeAt: 30, revealAt: 40, starter: 500_000n, gasPot: 2_000_000n, detective: 5_000_000n };

const queuedTx = (func: string, args: string[], send = "", caller = me, pkgPath = PKG) =>
  encodeTx({ msgs: [{ typeUrl: MSG_CALL, caller, send, maxDeposit: "", pkgPath, func, args }], fee: { gasWanted: 1n, gasFee: "1ugnot" }, signatures: [], memo: "" });
const create = (n: NewRound, caller = me) => queuedTx("Create", flows.createArgs(n), flows.createCoins(n), caller);

const roundOf = (id: number, over: Partial<RoundView> = {}): Partial<RoundView> => ({
  id, host: me, cancelled: false, occasion: hat.occasion, design: "secret-santa-2026", theme: "mono", title: hat.title, rules: "Budget: 20",
  registerBy: 10, drawBy: 20, exchangeAt: 30, revealAt: 40, starter: 500_000, invited: [], links: [], members: [], ...over,
});

/** A chain with queues (one per look) and rounds. */
function reads(queues: Uint8Array[][], rounds: Partial<RoundView>[] = []): Reads {
  let look = 0;
  const rpc = {
    queue: async () => queues[look++ % queues.length]!,
    qrender: async (_: string, path: string) =>
      path === "" ? `# Blind Hat\n\n## Recent rounds\n\n${rounds.map((r) => `- [${r.title!.replace(/!/g, "\\!")}](:round/${r.id}): inviting\n`).join("")}` : JSON.stringify(rounds.find((r) => path === `api/round/${r.id}`)),
  };
  return new Reads({ chainId: "dev", realm: PKG } as Config, rpc as unknown as Rpc, null, memoryVault());
}

describe("a hat sent before", () => {
  it("is found in the queue, even when only one node holds it", async () => {
    const junk = new Uint8Array([255, 1, 2]);
    const found = await earlierHat(reads([[junk], [junk, create(hat)]]), me, hat);
    expect(found?.state).toBe("queued");
    expect(found?.state === "queued" && hashHex(found.hash)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is not someone else's, another hat, or another realm's", async () => {
    const elsewhere = queuedTx("Create", flows.createArgs(hat), flows.createCoins(hat), me, "gno.land/r/y/v1");
    expect(await earlierHat(reads([[create(hat, other), create({ ...hat, title: "Another" }), create({ ...hat, gasPot: 1n }), elsewhere]]), me, hat)).toBeNull();
  });

  it("is found in a block, with whether anyone was invited", async () => {
    expect(await earlierHat(reads([[]], [roundOf(4)]), me, hat)).toEqual({ state: "made", id: 4, invited: false });
    expect(await earlierHat(reads([[]], [roundOf(4, { links: [{ key: "ab", state: "open" }] })]), me, hat)).toEqual({ state: "made", id: 4, invited: true });
  });

  it("is not a round that differs, or was cancelled", async () => {
    const others = [roundOf(8, { host: other }), roundOf(7, { cancelled: true }), roundOf(6, { drawBy: 21 }), roundOf(5, { title: "Another" })];
    expect(await earlierHat(reads([[]], others), me, hat)).toBeNull();
  });

  it("stops the send when the queue cannot be read", async () => {
    const r = reads([[]]);
    r.rpc.queue = async () => Promise.reject(new Error("down"));
    await expect(earlierHat(r, me, hat)).rejects.toThrow("down");
  });
});

describe("invitations sent before", () => {
  it("are found in the queue or on the round", async () => {
    const rounds = [roundOf(4), roundOf(5, { invited: [{ addr: other, via: "wallet" }] })];
    expect(await earlierInvitations(reads([[queuedTx("Invite", ["5", "", ""])]], rounds), me, 4)).toBeNull();
    expect((await earlierInvitations(reads([[queuedTx("Invite", ["4", "", ""])]], rounds), me, 4))?.state).toBe("queued");
    expect(await earlierInvitations(reads([[]], rounds), me, 5)).toEqual({ state: "made", id: 5, invited: true });
  });
});

it("recentRounds reads the link, not a title that looks like one", async () => {
  const rpc = { qrender: async () => "## Recent rounds\n\n- [x\\]\\(:round/9\\): y](:round/2): inviting\n- [b](:round/1): done\n" };
  expect((await recentRounds(rpc, PKG)).map((r) => r.id)).toEqual([2, 1]);
});
