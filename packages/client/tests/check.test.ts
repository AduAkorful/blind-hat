// "Check it yourself" on the realm fixtures' rounds: the plan, the results, the
// evidence file, and a checking service whose bytes are wrong or missing.
import { type ChangeView, type MemberView, type RoundView, MSG_CALL, encodeTx, hatHashBytes, testAddress } from "@blind-hat/chain";
import { type Change, type Open, type Round, CHAIN_ID, REALM, anna, annaMix, badBenMix, badBenMixRound, ben, cheat, gus, gusAgain, main, mainJoins, mainLeave, mainMixes, opens } from "@blind-hat/chain/rounds";
import { encodeHat, encodePoint, publicKeys, toBase64 } from "@blind-hat/crypto";
import { describe, expect, it } from "vitest";
import { type CheckItem, type CheckLine, Backend, Reads, checkMyself, checkPlan, evidenceOf, makeConfig, memoryVault } from "../src/index.ts";
import { bytesToHex, sha256 } from "./util.ts";

const FUNC = { join: "Join", leave: "Leave", mix: "Mix" } as const;
/** Arguments with the hat and proof where fetch.ts looks for them. */
function argsOf(id: number, c: Change): string[] {
  const [hat, proof] = [toBase64(c.hatBytes), toBase64(c.proof)];
  return c.kind === "join" ? [String(id), "n", "w", "s", hat, proof] : c.kind === "mix" ? [String(id), "s", hat, proof] : [String(id), hat, proof];
}

/** A chain that holds one call per block: the changes in order, then the Opens. */
function chainOf(r: Round, history: Change[], live: Change[], members: string[], opened: Open[] = []) {
  const id = Number(r.ref.round);
  const calls = [
    ...history.map((c) => ({ caller: testAddress(c.who), func: FUNC[c.kind] as string, args: argsOf(id, c) })),
    ...opened.map((o) => ({ caller: testAddress(o.who), func: "Open", args: [String(id), "s", toBase64(o.pieces)] })),
  ];
  const view = (c: Change): ChangeView => ({
    step: c.step,
    redraws: c.redraws,
    kind: c.kind,
    who: testAddress(c.who),
    before: hatHashBytes(r.ref, c.beforeBytes),
    after: hatHashBytes(r.ref, c.hatBytes),
    proof: bytesToHex(sha256(c.proof)),
    height: history.indexOf(c) + 1,
    time: 0,
  });
  const round = {
    id,
    step: r.step,
    redraws: r.redraws,
    startedAt: opened.length ? 1 : 0,
    waiting: false,
    want: "",
    hat: toBase64(encodeHat(r.hat)),
    members: members.map((n) => {
      const o = opened.find((x) => x.who === n);
      return { addr: testAddress(n), name: n, y: bytesToHex(encodePoint(publicKeys(r.keys(n)).Y)), out: "", opened: !!o, pieces: o ? bytesToHex(sha256(o.pieces)) : "", openHeight: o ? history.length + opened.indexOf(o) + 1 : 0 } as MemberView;
    }),
    history: history.map(view),
    live: live.map(view),
  } as unknown as RoundView;
  const read: number[] = [];
  const rpc = {
    qrender: async () => JSON.stringify(round),
    block: async (height: number) => {
      read.push(height);
      const c = calls[height - 1]!;
      const bytes = encodeTx({ msgs: [{ typeUrl: MSG_CALL, caller: c.caller, send: "", maxDeposit: "", pkgPath: REALM, func: c.func, args: c.args }], fee: { gasWanted: 1n, gasFee: "1ugnot" }, signatures: [], memo: "" });
      return { height, time: 0, txs: [{ index: 0, bytes, error: null, gasUsed: 0n, events: [] }] };
    },
  };
  return { round, rpc, read };
}

const cfg = makeConfig({ chainId: CHAIN_ID, realm: REALM });
const honest = () => chainOf(main, [...mainJoins, mainLeave, ...mainMixes], [...mainJoins.slice(0, 4), ...mainMixes], ["alice", "bob", "carol", "dave"], opens);
/** Two shuffles and the Opens: enough for where the bytes come from, and much quicker. */
const short = () => chainOf(main, [...mainJoins, mainLeave, ...mainMixes], mainJoins.slice(0, 2), ["alice", "bob", "carol", "dave"], opens);
const broken = () => chainOf(cheat, [anna, ben, gus, gusAgain, annaMix, badBenMix], [anna, annaMix, badBenMix], ["anna", "ben"]);

async function check(chain: ReturnType<typeof chainOf>, backend: Backend | null = null) {
  const plans: CheckItem[][] = [];
  const lines: CheckLine[] = [];
  const reads = new Reads(cfg, chain.rpc as never, backend, memoryVault());
  const report = await checkMyself(
    cfg,
    reads,
    chain.round.id,
    (l) => lines.push(l),
    (p) => plans.push(p),
  );
  return { report, plans, lines };
}

/** A checking service that answers change reads from `c`'s bytes. */
const service = (id: number, give: (step: number) => Change | undefined) =>
  new Backend("http://service", async (url) => {
    const c = give(Number(url.split("/").pop()));
    return { ok: !!c, status: c ? 200 : 404, json: async () => (c ? { func: FUNC[c.kind], caller: testAddress(c.who), args: argsOf(id, c), txHash: "t", height: 1 } : {}) };
  });

describe("check it yourself", () => {
  it("lists every check first, then a result for each in the same order", async () => {
    const chain = honest();
    const { report, plans, lines } = await check(chain);
    expect(plans).toEqual([checkPlan(chain.round)]);
    expect(plans[0]).toHaveLength(12);
    const bare = (i: CheckItem) => (i.kind === "open" ? ["open", i.name] : [i.step, i.name, i.what]);
    expect(lines.map(bare)).toEqual(plans[0]!.map(bare));
    expect(lines.map((l) => l.problem)).toEqual(lines.map(() => null));
    expect(lines.every((l) => l.state === "ok" && l.ok)).toBe(true);
    expect(evidenceOf(cfg, report)).toBeNull();
  });

  it("names a broken shuffle and gives the call that flags it", async () => {
    const { report, lines } = await check(broken());
    const bad = lines.filter((l) => l.state === "failed");
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ kind: "change", name: "ben", what: "mix", ok: false, problem: `Fails: mix round ${badBenMixRound} does not hold` });
    const e = JSON.parse(evidenceOf(cfg, report)!) as { chainId: string; realm: string; round: number; failures: { name: string; call: { func: string; args: string[] } }[] };
    expect(e).toMatchObject({ chainId: CHAIN_ID, realm: REALM, round: 2 });
    expect(e.failures).toHaveLength(1);
    expect(e.failures[0]!.call.func).toBe("Flag");
    expect(e.failures[0]!.call.args).toEqual(["2", String(badBenMix.step), "mix", String(badBenMixRound), toBase64(badBenMix.beforeBytes), toBase64(badBenMix.proof), toBase64(badBenMix.hatBytes)]);
  });

  it("says a check could not run, rather than that the card is bad", async () => {
    const chain = short();
    const gone = chain.round.members.at(-1)!.openHeight;
    const block = chain.rpc.block;
    chain.rpc.block = async (h) => {
      if (h === gone) throw new Error("no block");
      return block(h);
    };
    const { report, lines } = await check(chain);
    const off = lines.filter((l) => l.state !== "ok");
    expect(off).toHaveLength(1);
    expect(off[0]).toMatchObject({ state: "unchecked", ok: false, problem: "Could not check: no block" });
    expect(evidenceOf(cfg, report)).toBeNull();
  });

  it("goes on past a shuffle it can't read, and leaves only what needs it undone", async () => {
    const chain = honest();
    const gone = chain.round.live.find((c) => c.kind === "mix")!;
    const block = chain.rpc.block;
    chain.rpc.block = async (h) => {
      if (h === gone.height) throw new Error("no block");
      return block(h);
    };
    const { plans, lines } = await check(chain);
    expect(lines).toHaveLength(plans[0]!.length);
    // Its own check, and the one built on its hat.
    expect(lines.flatMap((l, i) => (l.state === "ok" ? [] : [[i, l.state]]))).toEqual([
      [4, "unchecked"],
      [5, "unchecked"],
    ]);
  });

  it("takes changes from the service, and only Opens from the blocks", async () => {
    const chain = short();
    const all = [...mainJoins, mainLeave, ...mainMixes];
    const { lines } = await check(chain, service(1, (step) => all.find((c) => c.step === step)));
    expect(lines.every((l) => l.ok)).toBe(true);
    expect(new Set(chain.read)).toEqual(new Set(chain.round.members.map((m) => m.openHeight)));
  });

  it("reads the blocks instead when the service's bytes don't match the chain", async () => {
    // The right hat with another change's proof: without the hash check, an honest member would look like a cheat.
    const chain = short();
    const all = [...mainJoins, mainLeave, ...mainMixes];
    const { lines } = await check(
      chain,
      service(1, (step) => {
        const c = all.find((x) => x.step === step);
        const other = all.find((x) => x.kind === c?.kind && x.step !== step);
        return c && { ...c, proof: other?.proof ?? c.proof };
      }),
    );
    expect(lines.map((l) => l.state)).toEqual(lines.map(() => "ok"));
  });
});
