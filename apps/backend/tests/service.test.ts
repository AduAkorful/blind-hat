import { type AddressInfo } from "node:net";
import { type ChangeView, type MemberView, type RealmCall, type RoundView, MSG_CALL, hatHashBytes, testAddress } from "@blind-hat/chain";
import { encodeHat, encodePoint, newLinkKey, publicKeys, signRequest, toBase64 } from "@blind-hat/crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { afterEach, describe, expect, it } from "vitest";
import {
  type Change,
  type Open,
  type Round,
  CHAIN_ID,
  REALM,
  anna,
  annaMix,
  badBenMix,
  badBenMixRound,
  badCard,
  badLeave,
  badLock,
  badMix,
  ben,
  cheat,
  cleo,
  gus,
  gusAgain,
  hugo,
  main,
  mainJoins,
  mainLeave,
  mainMixes,
  mainNames,
  opens,
} from "@blind-hat/chain/rounds";
import { Checker, changeKey } from "../src/checker.ts";
import { ConfigError, loadConfig } from "../src/config.ts";
import { SqliteStore } from "../src/sqlite.ts";
import type { Store } from "../src/store.ts";
import { Surreal } from "surrealdb";
import { SurrealStore } from "../src/surreal.ts";
import { serve } from "../src/http.ts";
import { relayProblem } from "../src/relay.ts";
import { runJob } from "../src/worker.ts";

const quiet = { info: () => {}, warn: () => {} };
const stores: Store[] = [];
afterEach(async () => {
  while (stores.length) await stores.pop()!.close();
});

// Every store test runs against SQLite, and against SurrealDB too when TEST_SURREAL_* names a
// throwaway database (its name must start with "test": the tests empty its tables first).
const surrealTest = process.env.TEST_SURREAL_URL
  ? {
      url: process.env.TEST_SURREAL_URL,
      namespace: process.env.TEST_SURREAL_NS ?? "",
      database: process.env.TEST_SURREAL_DB ?? "",
      username: process.env.TEST_SURREAL_USER ?? "",
      password: process.env.TEST_SURREAL_PASS ?? "",
    }
  : null;

async function makeSurreal(): Promise<Store> {
  const o = surrealTest!;
  if (!o.database.startsWith("test")) throw new Error("TEST_SURREAL_DB must start with \"test\": the tests empty its tables");
  const first = await SurrealStore.open(o, CHAIN_ID, REALM);
  await first.close();
  const db = new Surreal();
  await db.connect(o.url, { namespace: o.namespace, database: o.database, authentication: { username: o.username, password: o.password } });
  await db.query("DELETE cursor; DELETE calls; DELETE hats; DELETE rounds; DELETE wallet_rounds; DELETE checks; DELETE relays;").collect();
  await db.close();
  return SurrealStore.open(o, CHAIN_ID, REALM);
}

const makers: [string, () => Promise<Store>][] = [
  ["sqlite", async () => new SqliteStore(":memory:", CHAIN_ID, REALM)],
  ...(surrealTest ? ([["surrealdb", makeSurreal]] as [string, () => Promise<Store>][]) : []),
];

// --- A stored round built from the fixture rounds

const heightOf = (c: Change) => 100 + c.step;
const view = (r: Round, c: Change): ChangeView => ({
  step: c.step,
  redraws: c.redraws,
  kind: c.kind,
  who: testAddress(c.who),
  before: hatHashBytes(r.ref, c.beforeBytes),
  after: hatHashBytes(r.ref, c.hatBytes),
  proof: bytesToHex(sha256(c.proof)),
  height: heightOf(c),
  time: 0,
});
const lockKey = (r: Round, who: string) => encodePoint(publicKeys(r.keys(who)).Y);

/** The call that made a change, as the follower would have stored it. */
function callOf(r: Round, c: Change): RealmCall {
  const id = String(r.ref.round);
  const salt = toBase64(sha256(c.salt ?? new Uint8Array(32)));
  const args =
    c.kind === "join"
      ? [id, c.who, "", salt, toBase64(c.hatBytes), toBase64(c.proof)]
      : c.kind === "mix"
        ? [id, salt, toBase64(c.hatBytes), toBase64(c.proof)]
        : [id, toBase64(c.hatBytes), toBase64(c.proof)];
  const func = { join: "Join", mix: "Mix", leave: "Leave" }[c.kind];
  return {
    height: heightOf(c),
    time: 0,
    txIndex: 0,
    msgIndex: 0,
    txHash: toBase64(sha256(c.proof)),
    msg: { typeUrl: MSG_CALL, caller: testAddress(c.who), send: "", maxDeposit: "", pkgPath: REALM, func, args },
  };
}

function openCall(r: Round, o: Open, height: number): RealmCall {
  return {
    height,
    time: 0,
    txIndex: 0,
    msgIndex: 0,
    txHash: toBase64(sha256(o.pieces)),
    msg: { typeUrl: MSG_CALL, caller: testAddress(o.who), send: "", maxDeposit: "", pkgPath: REALM, func: "Open", args: [String(r.ref.round), toBase64(o.salt), toBase64(o.pieces)] },
  };
}

function roundView(r: Round, history: Change[], live: Change[], members: string[], opened: Open[] = []): RoundView {
  const openedBy = new Map(opened.map((o, i) => [o.who, { o, height: 500 + i }]));
  return {
    id: Number(r.ref.round),
    host: testAddress(members[0]!),
    cancelled: false,
    step: r.step,
    redraws: r.redraws,
    startedAt: opened.length > 0 ? 1 : 0,
    roundSeed: "",
    registerBy: 2_000_000_000,
    drawBy: 2_000_000_000,
    exchangeAt: 2_000_000_000,
    revealAt: 0,
    waiting: false,
    want: "",
    lastChange: 10,
    createdAt: 1,
    hat: toBase64(encodeHat(r.hat)),
    invited: [],
    requests: [],
    links: [],
    flags: [],
    winners: [],
    prizeFixed: false,
    members: members.map(
      (n) =>
        ({
          addr: testAddress(n),
          y: bytesToHex(lockKey(r, n)),
          out: "",
          done: true,
          owesMix: false,
          asked: false,
          joinPos: 0,
          opened: openedBy.has(n),
          pieces: openedBy.has(n) ? bytesToHex(sha256(openedBy.get(n)!.o.pieces)) : "",
          openHeight: openedBy.get(n)?.height ?? 0,
          guess: "",
          card: -1,
          claimed: false,
        }) as MemberView,
    ),
    history: history.map((c) => view(r, c)),
    live: live.map((c) => view(r, c)),
  } as unknown as RoundView;
}

async function storeWith(make: () => Promise<Store>, r: Round, history: Change[], round: RoundView, opened: Open[] = []): Promise<Store> {
  const store = await make();
  stores.push(store);
  await store.addCalls(history.map((c) => callOf(r, c)));
  await store.addCalls(opened.map((o, i) => openCall(r, o, 500 + i)));
  await store.putRound(round, 1000);
  return store;
}

const checkerFor = (store: Store) => new Checker(store, { run: async (job) => runJob(job) }, { chainId: CHAIN_ID, realm: REALM, sender: null, log: quiet });

describe.each(makers)("the checker on %s", (_name, make) => {
  it("checks the honest round clean, Opens included", async () => {
    const history = [...mainJoins, mainLeave, ...mainMixes];
    const live = [...mainJoins.slice(0, 4), ...mainMixes];
    const round = roundView(main, history, live, mainNames.slice(0, 4), opens);
    const store = await storeWith(make, main, history, round, opens);
    await checkerFor(store).schedule([round.id]);
    const checks = await store.checks(round.id);
    expect(checks).toHaveLength(live.length + opens.length);
    expect(checks.map((c) => [c.key, c.status, c.error])).toEqual(checks.map((c) => [c.key, "ok", null]));
  });

  it("finds the cheat, records it, and checks on once the round moves", async () => {
    const history = [anna, badLock, badMix, badCard, ben, cleo, gus, badLeave, gusAgain, hugo, annaMix, badBenMix];
    const live = [anna, ben, gusAgain, annaMix, badBenMix];
    const round = roundView(cheat, history, live, ["anna", "ben", "gus"]);
    const store = await storeWith(make, cheat, history, round);
    const checker = checkerFor(store);
    await checker.schedule([round.id]);
    const bad = (await store.check(round.id, changeKey(view(cheat, badBenMix))))!;
    expect(bad.status).toBe("failed");
    expect(bad.finding).toMatchObject({ kind: "flag", part: "mix", k: badBenMixRound });
    expect((await store.checks(round.id)).filter((c) => c.status === "ok")).toHaveLength(4);
    // A second pass checks nothing again.
    await checker.schedule([round.id]);
    expect(await store.checks(round.id)).toHaveLength(5);
  });

  it("stores hats so a change's hat can be found by hash", async () => {
    const history = [anna, badLock, badCard];
    const store = await storeWith(make, cheat, history, roundView(cheat, history, [anna], ["anna"]));
    expect(await store.hat(2, hatHashBytes(cheat.ref, badLock.hatBytes))).toEqual(badLock.hatBytes);
    expect(await store.hat(2, hatHashBytes(cheat.ref, badCard.hatBytes))).toEqual(badCard.hatBytes);
    expect(await store.hat(2, hatHashBytes(cheat.ref, anna.beforeBytes))).toEqual(anna.beforeBytes);
    void [cleo, gus, hugo, badMix];
  });
});

describe.each(makers)("the store on %s", (_name, make) => {
  it("keeps the cursor with the block's calls, finds calls by height, and counts relays", async () => {
    const store = await make();
    stores.push(store);
    expect(await store.cursor()).toBeNull();
    const calls = [callOf(main, mainJoins[0]!), callOf(main, mainJoins[1]!)];
    await store.commitBlock(calls, calls[0]!.height);
    await store.commitBlock([], 77);
    expect(await store.cursor()).toBe(77);
    expect((await store.callsAt(calls[0]!.height)).map((c) => [c.height, c.msg.func])).toEqual([[calls[0]!.height, "Join"]]);
    expect(await store.callsAt(9999)).toEqual([]);

    const at = 1_000_000;
    await store.addRelay({ round: 4, who: "a", ip: "1.1.1.1", at, status: "sent", tx: "h", error: null });
    await store.addRelay({ round: 4, who: "b", ip: "1.1.1.1", at: at + 5, status: "refused", tx: null, error: "x" });
    await store.addRelay({ round: 5, who: "c", ip: "2.2.2.2", at: at + 9, status: "failed", tx: null, error: "y" });
    expect(await store.relaysSince(at, { ip: "1.1.1.1" })).toBe(1);
    expect(await store.relaysSince(at, { round: 4 })).toBe(1);
    expect(await store.relaysSince(at + 6, { round: 4 })).toBe(0);
    expect(await store.relaysSince(at, { ip: "9.9.9.9" })).toBe(0);
  });

  it("lists a wallet's rounds, which are over, and what it claimed", async () => {
    const store = await make();
    stores.push(store);
    const history = [...mainJoins.slice(0, 2)];
    const one = roundView(main, history, history, ["alice", "bob"]);
    await store.putRound({ ...one, phase: "Registering" }, 10);
    await store.putRound({ ...one, id: 2, phase: "Finished" }, 11);
    expect(await store.activeRoundIds()).toEqual([1]);
    const mine = await store.roundsOf(testAddress("bob"));
    expect(mine.map((r) => [r.round.id, r.roles])).toEqual([[2, ["member"]], [1, ["member"]]]);
    expect(await store.round(3)).toBeNull();
    expect(await store.claimedAwards(testAddress("bob"))).toEqual(new Set());
    expect(await store.pendingChecks()).toBe(0);
    await store.putCheck({ round: 1, key: "change:1", status: "pending", finding: null, error: null, ms: 0, flagTx: null, flagError: null });
    expect(await store.pendingChecks()).toBe(1);
    await store.putCheck({ round: 1, key: "change:1", status: "ok", finding: { why: "x" }, error: null, ms: 1.5, flagTx: null, flagError: null });
    expect(await store.pendingChecks()).toBe(0);
    expect((await store.check(1, "change:1"))?.finding).toEqual({ why: "x" });
  });
});

// --- Pure parts

describe("config", () => {
  it("defaults to gnodev", () => {
    const c = loadConfig({});
    expect([c.network, c.chainId, c.checkerKey, c.port]).toEqual(["local", "dev", null, 8787]);
  });
  it("reads SurrealDB settings, all or none", () => {
    expect(loadConfig({}).surreal).toBeNull();
    const all = { SURREAL_URL: "wss://x.example/rpc", SURREAL_NS: "n", SURREAL_DB: "d", SURREAL_USER: "u", SURREAL_PASS: "p" };
    expect(loadConfig(all).surreal).toEqual({ url: "wss://x.example/rpc", namespace: "n", database: "d", username: "u", password: "p" });
    expect(() => loadConfig({ ...all, SURREAL_PASS: "" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...all, SURREAL_URL: "ftp://x" })).toThrow(ConfigError);
  });
  it("refuses bad settings", () => {
    for (const env of [{ NETWORK: "mars" }, { NETWORK: "onyx" }, { CHECKER_KEY: "abc" }, { PORT: "x" }, { REALM_PATH: "gno.land/r/demo/x" }]) {
      expect(() => loadConfig(env), JSON.stringify(env)).toThrow(ConfigError);
    }
  });
});

describe("relayProblem", () => {
  const link = newLinkKey(new Uint8Array(32).fill(7));
  const ref = { chainId: CHAIN_ID, realm: REALM, round: 9n };
  const who = testAddress("zoe");
  const base = (): RoundView =>
    ({
      id: 9,
      cancelled: false,
      startedAt: 0,
      registerBy: 2000,
      gasPot: 1_000_000,
      relayFee: 60_000,
      links: [{ key: bytesToHex(link.publicKey), state: "open" }],
      members: [],
      invited: [],
      requests: [],
    }) as unknown as RoundView;
  const req = (name = "Zoe") => ({ round: 9, who, name, linkKey: toBase64(link.publicKey), sig: toBase64(signRequest(link.secretKey, ref, who, name)) });

  it("passes a good request", () => {
    expect(relayProblem(base(), req(), ref, 1000)).toBeNull();
  });
  it("refuses what the realm would refuse", () => {
    const cases: [string, RoundView, ReturnType<typeof req>, number][] = [
      ["late", base(), req(), 3000],
      ["used link", { ...base(), links: [{ key: bytesToHex(link.publicKey), state: "used" }] }, req(), 1000],
      ["asked", { ...base(), requests: [{ addr: who }] } as unknown as RoundView, req(), 1000],
      ["bad sig", base(), { ...req(), name: "Zed" }, 1000],
      ["long name", base(), req("x".repeat(41)), 1000],
      ["empty pot", { ...base(), gasPot: 100 }, req(), 1000],
      ["bad address", base(), { ...req(), who: "g1nope" }, 1000],
    ];
    for (const [what, r, q, now] of cases) expect(relayProblem(r, q, ref, now), what).not.toBeNull();
  });
});

describe.each(makers)("http on %s", (_name, make) => {
  it("serves a round with its checks, its hats, and a wallet's notices", async () => {
    const history = [...mainJoins.slice(0, 2)];
    const round = roundView(main, history, history, ["alice", "bob"]);
    const store = await storeWith(make, main, history, round);
    await checkerFor(store).schedule([round.id]);
    const server = serve({
      store,
      corsOrigin: "http://app.test",
      checker: null,
      status: () => ({ height: 1, tip: 1, queued: 0, checking: 0 }),
      relay: async () => ({ ok: false, status: 503, error: "this service does not relay" }),
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const got = await fetch(`${base}/rounds/1`);
      expect(got.headers.get("access-control-allow-origin")).toBe("http://app.test");
      const body = (await got.json()) as { checks: { changes: { status: string }[] } };
      expect(body.checks.changes.map((c) => c.status)).toEqual(["ok", "ok"]);

      const hash = round.live[1]!.after;
      expect(((await (await fetch(`${base}/rounds/1/hats/${hash}`)).json()) as { hat: string }).hat).toBe(toBase64(mainJoins[1]!.hatBytes));
      const change = (await (await fetch(`${base}/rounds/1/changes/1`)).json()) as { func: string; args: string[] };
      expect(change.func).toBe("Join");
      expect((await fetch(`${base}/rounds/1/hats/zz`)).status).toBe(400);
      expect((await fetch(`${base}/rounds/77`)).status).toBe(404);

      const rounds = (await (await fetch(`${base}/wallets/${testAddress("bob")}/rounds`)).json()) as { id: number; roles: string[] }[];
      expect(rounds).toEqual([expect.objectContaining({ id: 1, roles: ["member"] })]);
      expect((await fetch(`${base}/wallets/g1bad/notifications`)).status).toBe(400);
      expect(Array.isArray(await (await fetch(`${base}/wallets/${testAddress("bob")}/notifications`)).json())).toBe(true);

      const relayed = await fetch(`${base}/relay`, { method: "POST", body: JSON.stringify({ round: 1, who: "x", name: "y", linkKey: "", sig: "" }) });
      expect(relayed.status).toBe(503);
      expect((await fetch(`${base}/relay`, { method: "POST", body: "{" })).status).toBe(400);
      expect(((await (await fetch(`${base}/healthz`)).json()) as { ok: boolean }).ok).toBe(true);
    } finally {
      await new Promise((done) => server.close(done));
    }
  });
});
