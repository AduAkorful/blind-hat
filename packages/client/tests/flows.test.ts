import { testAddress } from "@blind-hat/chain";
import { describe, expect, it } from "vitest";
import { type App, Problem, type Signer, flows, inlineJobs, loadSecret, memoryVault, parseLink, startProblem } from "../src/index.ts";
import { CFG, FakeChain } from "./fake.ts";

const DAY = 24 * 3600;
const host = testAddress("host");
const names = ["anna", "ben", "cleo", "dora"];
const addrs = names.map((n) => testAddress(n));

function appFor(chain: FakeChain, who: string, opts: Partial<App> = {}): App {
  const vault = memoryVault();
  return { cfg: CFG, reads: chain.reads(vault), backend: null, vault, jobs: inlineJobs, wallet: chain.signer(who), quick: null, ...opts };
}

async function newRound(chain: FakeChain) {
  const h = appFor(chain, host);
  const t = chain.time;
  const { id } = await flows.createRound(h, {
    occasion: "secret-santa",
    title: "Office party",
    registerBy: t + DAY,
    drawBy: t + 4 * DAY,
    exchangeAt: t + 6 * DAY,
    revealAt: t + 7 * DAY,
    starter: 500_000n,
    gasPot: 3_000_000n,
  });
  return { h, id };
}

const refusal = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(Problem);
    expect((e as Problem).kind).toBe("precheck");
    return (e as Problem).message;
  }
  throw new Error("expected a refusal");
};

describe("flows on a fake chain", () => {
  it("plays a round: create, invite, register, start, open, and everyone reads a different recipient", async () => {
    const chain = new FakeChain();
    const { h, id } = await newRound(chain);
    expect(chain.sent[0]!.send).toBe("3000000ugnot");

    const inv = await flows.invite(h, id, addrs.slice(0, 3), 1, "https://app.test");
    expect(inv.links).toHaveLength(1);
    const link = parseLink(inv.links[0]!)!;
    expect(link.round).toBe(id);

    // dora joins through the link, paying her own request.
    chain.balances.set(addrs[3]!, 1_000_000n);
    const dora = appFor(chain, addrs[3]!);
    const req = await flows.requestToJoin(dora, id, link.key!, "Dora");
    expect(req.relayed).toBe(false);
    await flows.approve(h, id, addrs[3]!);

    const apps = names.map((_, i) => (i === 3 ? dora : appFor(chain, addrs[i]!)));
    const codes: (string | null)[] = [];
    const counts: number[] = [];
    for (const [i, a] of apps.entries()) {
      // The proof pips fill from these: one report per round of the mix proof.
      const done: number[] = [];
      const reg = await flows.register(a, id, names[i]!, `wish ${i}`, (p) => p.done !== undefined && p.total === 80 && done.push(p.done));
      codes.push(reg.recoveryCode);
      counts.push(done.length);
      expect(done.at(-1)).toBe(80);
    }
    expect(codes.every((c) => c?.startsWith("BH1-"))).toBe(true);
    // The first report is 0, before any round is proved.
    expect(counts.every((n) => n === 81)).toBe(true);

    // Start waits for the checking window.
    expect(startProblem(chain.round(id), chain.time)).toMatch(/30 minutes/);
    chain.time += 31 * 60;
    expect(startProblem(chain.round(id), chain.time)).toBeNull();
    await flows.start(h, id);

    for (const a of apps) await flows.open(a, id);
    expect(chain.round(id).roundSeed).not.toBe("");

    const gives = new Map<string, string>();
    for (const [i, a] of apps.entries()) {
      const r = await flows.recipient(a, id);
      expect(r).not.toBeNull();
      expect(r!.addr).not.toBe(addrs[i]);
      gives.set(addrs[i]!, r!.addr);
    }
    // One circle through everyone: follow it from anna and come back after four steps.
    let at = addrs[0]!;
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      seen.add(at);
      at = gives.get(at)!;
    }
    expect(at).toBe(addrs[0]);
    expect(seen.size).toBe(4);
  });

  it("refuses before asking for a signature", async () => {
    const chain = new FakeChain();
    const { h, id } = await newRound(chain);
    const before = chain.sent.length;
    const stranger = appFor(chain, testAddress("zed"));
    expect(await refusal(flows.register(stranger, id, "Zed", ""))).toBe("This wallet is not invited to this round.");
    expect(await refusal(flows.start(stranger, id))).toBe("Only the host can do this.");
    expect(await refusal(flows.invite(h, id, ["g1nope"], 0, "x"))).toBe("Not a wallet address: g1nope");
    expect(await refusal(flows.register(appFor(chain, addrs[0]!), id, "x".repeat(41), ""))).toMatch(/name is too long/);
    expect(await refusal(flows.open(h, id))).toBe("The round has not started.");
    expect(await refusal(flows.start(h, id))).toBe("A round needs at least four members.");
    const t = chain.time;
    expect(await refusal(flows.createRound(h, { occasion: "secret-santa", title: "T", registerBy: t - 1, drawBy: t, exchangeAt: t, revealAt: 0, starter: 0n, gasPot: 0n }))).toBe(
      "Register by must be in the future.",
    );
    expect(
      await refusal(flows.createRound(h, { occasion: "secret-santa", title: "T", registerBy: t + 9, drawBy: t + 5, exchangeAt: t + 10, revealAt: 0, starter: 0n, gasPot: 0n })),
    ).toBe("Dates must run register by, draw by, then exchange day.");
    expect(
      await refusal(
        flows.createRound(h, { occasion: "secret-santa", title: "T", registerBy: t + 1, drawBy: t + 2, exchangeAt: t + 3, revealAt: 0, starter: 0n, gasPot: 0n, detective: 5n }),
      ),
    ).toBe("A Detective pot needs a reveal night.");
    expect(await refusal(flows.createRound(h, { occasion: "easter", title: "T", registerBy: t + 1, drawBy: t + 2, exchangeAt: t + 3, revealAt: 0, starter: 0n, gasPot: 0n }))).toBe(
      "That occasion is not on the list.",
    );
    chain.time += 2 * DAY;
    expect(await refusal(flows.invite(h, id, [addrs[0]!], 0, "x"))).toBe("Registration has closed.");
    expect(chain.sent.length).toBe(before);
  });

  it("saves the secrets before the Join is sent, and restores them from the recovery code", async () => {
    const chain = new FakeChain();
    const { h, id } = await newRound(chain);
    await flows.invite(h, id, [addrs[0]!], 0, "x");
    const a = appFor(chain, addrs[0]!);
    let heldAtSend = false;
    chain.before = (s) => {
      if (s.func === "Join") void loadSecret(a.vault, { chainId: CFG.chainId, realm: CFG.realm, round: id, wallet: addrs[0]! }).then((x) => (heldAtSend = x !== null));
    };
    const { recoveryCode } = await flows.register(a, id, "Anna", "");
    expect(heldAtSend).toBe(true);

    // A new browser holds nothing until the code is typed in, in lower case with spaces.
    const b = appFor(chain, addrs[0]!);
    expect(await flows.holdsSecrets(b, chain.round(id))).toBe(false);
    await flows.restoreSecrets(b, id, recoveryCode!.toLowerCase().replace(/-/g, " "));
    expect(await flows.holdsSecrets(b, chain.round(id))).toBe(true);
  });

  it("still shows the recovery code when the first try failed after the secrets were saved", async () => {
    const chain = new FakeChain();
    const { h, id } = await newRound(chain);
    await flows.invite(h, id, [addrs[0]!], 0, "x");
    const a = appFor(chain, addrs[0]!);
    let fail = true;
    chain.before = (c) => {
      if (c.func === "Join" && fail) {
        fail = false;
        throw new Problem("network", "The chain could not be reached.");
      }
    };
    await expect(flows.register(a, id, "Anna", "")).rejects.toThrow();
    const second = await flows.register(a, id, "Anna", "");
    expect(second.recoveryCode).toMatch(/^BH1-/);
    expect(await flows.myRecoveryCode(a, id)).toBe(second.recoveryCode);
  });

  it("works a Join out again when the hat changed under it", async () => {
    const chain = new FakeChain();
    const { h, id } = await newRound(chain);
    await flows.invite(h, id, addrs.slice(0, 2), 0, "x");
    const anna = appFor(chain, addrs[0]!);
    const ben = appFor(chain, addrs[1]!);
    // Ben's card lands while Anna's is being worked out.
    let once = true;
    const slow: Signer = {
      ...anna.wallet,
      call: async (c) => {
        if (once && c.func === "Join") {
          once = false;
          chain.before = null;
          await flows.register(ben, id, "Ben", "");
        }
        return anna.wallet.call(c);
      },
    };
    await flows.register({ ...anna, wallet: slow, quick: null }, id, "Anna", "");
    expect(chain.round(id).members.map((m) => m.name)).toEqual(["Ben", "Anna"]);
  });

  it("falls back to the wallet when the session key cannot sign", async () => {
    const chain = new FakeChain();
    const { h, id } = await newRound(chain);
    await flows.invite(h, id, [addrs[0]!], 0, "x");
    const spent: Signer = {
      kind: "session",
      address: addrs[0]!,
      call: async () => {
        throw new Problem("refused", "This browser's signing key has used its allowance for today.");
      },
    };
    const a = appFor(chain, addrs[0]!, { quick: spent });
    await flows.register(a, id, "Anna", "");
    expect(chain.round(id).members).toHaveLength(1);
  });
});
