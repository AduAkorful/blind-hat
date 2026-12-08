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
import { Store } from "../src/db.ts";
import { serve } from "../src/http.ts";
import { notices } from "../src/notify.ts";
import { relayProblem } from "../src/relay.ts";
import { runJob } from "../src/worker.ts";

const quiet = { info: () => {}, warn: () => {} };
const stores: Store[] = [];
afterEach(() => {
  while (stores.length) stores.pop()!.close();
});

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

function storeWith(r: Round, history: Change[], round: RoundView, opened: Open[] = []): Store {
  const store = new Store(":memory:", CHAIN_ID, REALM);
  stores.push(store);
  store.addCalls(history.map((c) => callOf(r, c)));
  store.addCalls(opened.map((o, i) => openCall(r, o, 500 + i)));
  store.putRound(round, 1000);
  return store;
}

const checkerFor = (store: Store) => new Checker(store, { run: async (job) => runJob(job) }, { chainId: CHAIN_ID, realm: REALM, sender: null, log: quiet });

describe("the checker", () => {
  it("checks the honest round clean, Opens included", async () => {
    const history = [...mainJoins, mainLeave, ...mainMixes];
    const live = [...mainJoins.slice(0, 4), ...mainMixes];
    const round = roundView(main, history, live, mainNames.slice(0, 4), opens);
    const store = storeWith(main, history, round, opens);
    await checkerFor(store).schedule([round.id]);
    const checks = store.checks(round.id);
    expect(checks).toHaveLength(live.length + opens.length);
    expect(checks.map((c) => [c.key, c.status, c.error])).toEqual(checks.map((c) => [c.key, "ok", null]));
  });

  it("finds the cheat, records it, and checks on once the round moves", async () => {
    const history = [anna, badLock, badMix, badCard, ben, cleo, gus, badLeave, gusAgain, hugo, annaMix, badBenMix];
    const live = [anna, ben, gusAgain, annaMix, badBenMix];
    const round = roundView(cheat, history, live, ["anna", "ben", "gus"]);
    const store = storeWith(cheat, history, round);
    const checker = checkerFor(store);
    await checker.schedule([round.id]);
    const bad = store.check(round.id, changeKey(view(cheat, badBenMix)))!;
    expect(bad.status).toBe("failed");
    expect(bad.finding).toMatchObject({ kind: "flag", part: "mix", k: badBenMixRound });
    expect(store.checks(round.id).filter((c) => c.status === "ok")).toHaveLength(4);
    // A second pass checks nothing again.
    await checker.schedule([round.id]);
    expect(store.checks(round.id)).toHaveLength(5);
  });

  it("stores hats so a change's hat can be found by hash", () => {
    const history = [anna, badLock, badCard];
    const store = storeWith(cheat, history, roundView(cheat, history, [anna], ["anna"]));
    expect(store.hat(2, hatHashBytes(cheat.ref, badLock.hatBytes))).toEqual(badLock.hatBytes);
    expect(store.hat(2, hatHashBytes(cheat.ref, badCard.hatBytes))).toEqual(badCard.hatBytes);
    expect(store.hat(2, hatHashBytes(cheat.ref, anna.beforeBytes))).toEqual(anna.beforeBytes);
    void [cleo, gus, hugo, badMix];
  });
});

// --- Pure parts

describe("config", () => {
  it("defaults to gnodev", () => {
    const c = loadConfig({});
    expect([c.network, c.chainId, c.checkerKey, c.port]).toEqual(["local", "dev", null, 8787]);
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

describe("notices", () => {
  const D = 24 * 3600;
  const me = testAddress("alice");
  const member = (o: Partial<MemberView> = {}): MemberView =>
    ({ addr: me, out: "", asked: false, done: true, owesMix: false, joinPos: 0, opened: false, guess: "", card: -1, claimed: false, ...o }) as MemberView;
  const round = (o: Partial<RoundView> = {}): RoundView =>
    ({
      id: 4,
      host: testAddress("host"),
      cancelled: false,
      createdAt: 10,
      registerBy: 1000,
      drawBy: 5 * D,
      exchangeAt: 6 * D,
      revealAt: 7 * D,
      startedAt: 0,
      roundSeed: "",
      redraws: 0,
      step: 3,
      lastChange: 20,
      invited: [],
      requests: [],
      members: [],
      flags: [],
      winners: [],
      prizeFixed: false,
      ...o,
    }) as RoundView;
  const kinds = (r: RoundView, now: number) => notices(me, [r], now).map((n) => n.kind);

  it("follows a member through a round", () => {
    expect(kinds(round({ invited: [{ addr: me, via: "" }] }), 100)).toEqual(["invited"]);
    expect(kinds(round({ members: [member({ owesMix: true, done: false })], redraws: 1 }), 100)).toEqual(["mix-owed", "redraw"]);
    expect(kinds(round({ members: [member({ asked: true })] }), 100)).toEqual(["asked-to-leave"]);
    expect(kinds(round({ members: [member({ joinPos: -1, done: false })], step: 9 }), 100)).toEqual(["register-again"]);
    expect(kinds(round({ members: [member()], startedAt: 2 * D }), 2 * D + 100)).toEqual(["open-now", "started"]);
    expect(kinds(round({ members: [member()], startedAt: 2 * D }), 4.5 * D)).toEqual(["draw-soon", "open-now", "started"]);
    expect(kinds(round({ members: [member({ opened: true })], startedAt: 2 * D, roundSeed: "ab" }), 6.5 * D)).toEqual(["exchange-day", "started"]);
    const prize = notices(me, [round({ members: [member({ opened: true, card: 2 })], startedAt: 2 * D, roundSeed: "ab", winners: [me], prizeFixed: true })], 8 * D);
    expect(prize.map((n) => [n.kind, n.action])).toEqual([
      ["prize", true],
      ["reveal-night", false],
      ["exchange-day", false],
      ["started", false],
    ]);
  });
  it("tells the host and members about upheld flags and cancellations", () => {
    expect(kinds(round({ members: [member()], flags: [{ by: "x", offender: "y", part: "mix 3", time: 50 }] }), 100)).toEqual(["flag-upheld"]);
    expect(kinds(round({ members: [member()], cancelled: true }), 100)).toEqual(["cancelled"]);
  });
  it("offers the launch awards a wallet has earned in its rounds", () => {
    const six = (o: Partial<MemberView>[] = []) =>
      ["alice", "b", "c", "d", "e", "f"].map((n, i) => member({ addr: testAddress(n), card: i, keepsake: "", ...o[i] }));
    const awards = (r: RoundView, held: string[] = []) => notices(me, [r], 9 * D, new Set(held)).filter((n) => n.kind === "award").map((n) => n.id);
    const drawn = { startedAt: 2 * D, roundSeed: "ab", prizeFixed: false };
    // A keepsake earns first-round; naming your Santa (card before yours) in a round of six earns detective.
    expect(awards(round({ ...drawn, members: six([{ keepsake: "4-1", keptAt: 6 * D, guess: testAddress("f") }]) }))).toEqual(["award:detective:4", "award:first-round"]);
    expect(awards(round({ ...drawn, members: six([{ keepsake: "4-1", guess: testAddress("b") }]) }), ["first-round"])).toEqual([]);
    // The host of a finished round of six, but not of five.
    expect(awards(round({ ...drawn, host: me, members: six([{}, { keepsake: "4-2" }]) }))).toEqual(["award:host:4"]);
    expect(awards(round({ ...drawn, host: me, members: six([{}, { keepsake: "4-2" }, {}, {}, {}, { out: "left" }]) }))).toEqual([]);
  });
  it("tells a link joiner their request was answered", () => {
    expect(kinds(round({ requests: [{ addr: me, status: "approved", at: 30 }] as RoundView["requests"] }), 100)).toEqual(["approved"]);
  });
});

describe("http", () => {
  it("serves a round with its checks, its hats, and a wallet's notices", async () => {
    const history = [...mainJoins.slice(0, 2)];
    const round = roundView(main, history, history, ["alice", "bob"]);
    const store = storeWith(main, history, round);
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
