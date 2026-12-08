// The developer page: wires packages/client to buttons, with no design at all.
// Thrown away once the real screens exist.
import { Rpc, keyFromHex, keyToHex, newKey } from "@blind-hat/chain";
import {
  type App,
  type Signer,
  Backend,
  Problem,
  Reads,
  Store,
  adenaFrom,
  adenaSigner,
  checkMyself,
  configFromEnv,
  connect,
  flows,
  keepsakePicture,
  keySigner,
  loadSessionKey,
  newSessionKey,
  parseLink,
  registerWithAdena,
  revokeWithAdena,
  roundCalendar,
  saveSessionKey,
  forgetSessionKey,
  sessionLine,
  sessionState,
  watch,
} from "@blind-hat/client";
import { workerJobs } from "../platform/jobs.ts";
import { indexedDbVault } from "../platform/vault.ts";

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const cfg = configFromEnv(env);
const rpc = new Rpc(cfg.rpc);
const backend = cfg.backend ? new Backend(cfg.backend) : null;
const vault = await indexedDbVault();
const reads = new Reads(cfg, rpc, backend, vault);
const jobs = workerJobs();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const val = (id: string) => $<HTMLInputElement>(id).value.trim();
const logEl = $("log");
const log = (line: string) => {
  logEl.textContent = `${new Date().toLocaleTimeString()}  ${line}\n${logEl.textContent ?? ""}`;
};

$("config").textContent = `${cfg.network} · ${cfg.chainId} · ${cfg.realm} · service ${cfg.backend ?? "none"}`;

const state = new Store<Record<string, unknown>>({});
state.subscribe((s) => ($("store").textContent = JSON.stringify(s, (_k, v) => (typeof v === "bigint" ? String(v) : v), 2)));

let wallet: Signer | null = null;
let quick: Signer | null = null;

function app(): App {
  if (!wallet) throw new Problem("wallet", "Connect a wallet first.");
  return { cfg, reads, backend, vault, jobs, wallet, quick, log };
}

const roundId = () => {
  const n = Number(val("round"));
  if (!Number.isSafeInteger(n) || n < 1) throw new Problem("precheck", "Enter a round id.");
  return n;
};

async function refresh() {
  const next: Record<string, unknown> = {};
  if (wallet) {
    next.wallet = { address: wallet.address, kind: wallet.kind, quick: quick?.kind ?? null };
    next.notices = await reads.notifications(wallet.address).catch((e) => String(e));
  }
  const id = Number(val("round"));
  if (id > 0) {
    next.round = await reads.round(id).catch((e) => String(e));
    next.checks = (await reads.checks(id))?.checks ?? null;
  }
  state.set(next);
}

async function useQuick(main: string) {
  const key = await loadSessionKey(vault, cfg.chainId, main);
  if (!key) return;
  const s = await sessionState(rpc, cfg.realm, main, key);
  log(sessionLine(s));
  quick = s.state === "ready" ? keySigner(rpc, cfg.chainId, key.secret, main) : null;
}

const gnot = (s: string) => BigInt(Math.round(Number(s) * 1_000_000));

const actions: Record<string, () => Promise<unknown>> = {
  async adena() {
    const client = adenaFrom((window as unknown as { adena?: unknown }).adena);
    if (!client) throw new Problem("wallet", "Adena is not installed in this browser.");
    const acc = await connect(client, cfg.chainId);
    wallet = adenaSigner(client, rpc, cfg.chainId, acc.address);
    await useQuick(acc.address);
    return acc.address;
  },
  async devkey() {
    if (cfg.network !== "local") throw new Problem("precheck", "Test keys are for the local chain only.");
    let hex = await vault.get("bh1:devkey");
    if (!hex) await vault.put("bh1:devkey", (hex = keyToHex(newKey())));
    wallet = keySigner(rpc, cfg.chainId, keyFromHex(hex));
    return `${wallet.address} (fund it with gnokey from test1)`;
  },
  async session() {
    const client = adenaFrom((window as unknown as { adena?: unknown }).adena);
    if (!client || wallet?.kind !== "adena") throw new Problem("wallet", "Connect Adena first.");
    const key = newSessionKey();
    const r = await registerWithAdena(client, rpc, wallet.address, key, cfg.realm);
    if (r === "unsupported") return "This Adena cannot register session keys; every step will ask Adena.";
    await saveSessionKey(vault, cfg.chainId, wallet.address, key);
    await useQuick(wallet.address);
    return r.hash;
  },
  async revoke() {
    const client = adenaFrom((window as unknown as { adena?: unknown }).adena);
    if (!client || wallet?.kind !== "adena") throw new Problem("wallet", "Connect Adena first.");
    const key = await loadSessionKey(vault, cfg.chainId, wallet.address);
    if (!key) return "No session key in this browser.";
    const hash = await revokeWithAdena(client, rpc, wallet.address, key);
    await forgetSessionKey(vault, cfg.chainId, wallet.address);
    quick = null;
    return hash;
  },
  async create() {
    const t = (await reads.latest()).time;
    const [reg, draw, ex, rev] = val("dates").split(/\s+/).map(Number);
    const [starter, pot] = val("pots").split(/\s+/);
    const r = await flows.createRound(app(), {
      occasion: "secret-santa",
      title: val("title"),
      registerBy: t + reg! * 60,
      drawBy: t + draw! * 60,
      exchangeAt: t + ex! * 60,
      revealAt: rev ? t + rev * 60 : 0,
      starter: gnot(starter ?? "0"),
      gasPot: gnot(pot ?? "0"),
    });
    $<HTMLInputElement>("round").value = String(r.id);
    return r;
  },
  async dates() {
    const r = await reads.round(roundId());
    const t = (await reads.latest()).time;
    const [reg, draw, ex, rev] = val("dates").split(/\s+/).map(Number);
    return flows.setDates(app(), r.id, { registerBy: t + reg! * 60, drawBy: t + draw! * 60, exchangeAt: t + ex! * 60, revealAt: r.revealAt ? t + rev! * 60 : 0 });
  },
  cancel: () => flows.cancelRound(app(), roundId()),
  invite: () => flows.invite(app(), roundId(), val("wallets").split("\n"), Number(val("nlinks") || 0), location.origin),
  async request() {
    const l = parseLink(val("link"));
    if (!l?.key) throw new Problem("precheck", "Paste an invitation link.");
    $<HTMLInputElement>("round").value = String(l.round);
    return flows.requestToJoin(app(), l.round, l.key, val("name"));
  },
  approve: () => flows.approve(app(), roundId(), val("addr")),
  decline: () => flows.decline(app(), roundId(), val("addr")),
  remove: () => flows.remove(app(), roundId(), val("addr")),
  windback: () => flows.windBack(app(), roundId(), val("addr")),
  register: () => flows.register(app(), roundId(), val("name"), val("wish"), (p) => log(p.step)),
  mix: () => flows.mix(app(), roundId(), (p) => log(p.step)),
  leave: () => flows.leave(app(), roundId(), (p) => log(p.step)),
  restore: () => flows.restore(app(), roundId()),
  start: () => flows.start(app(), roundId()),
  async redraw() {
    const t = (await reads.latest()).time;
    return flows.redraw(app(), roundId(), t + 24 * 3600 + 600);
  },
  async check() {
    const rep = await checkMyself(cfg, reads, roundId(), (l) => log(`${l.name} ${l.kind === "change" ? l.what : "open"} ${l.ok ? "✓" : `✗ ${l.problem}`} (${Math.round(l.ms)} ms)`));
    return `${rep.changes.length} changes, ${rep.opens.length} opens checked`;
  },
  open: () => flows.open(app(), roundId(), (p) => log(p.step)),
  envelope: () => flows.recipient(app(), roundId(), (p) => log(p.step)),
  guess: () => flows.guess(app(), roundId(), val("addr")),
  reveal: () => flows.reveal(app(), roundId()),
  keep: () => flows.keep(app(), roundId()),
  prize: () => flows.claimPrize(app(), roundId()),
  refund: () => flows.refund(app(), roundId()),
  award: () => flows.claimAward(app(), val("award"), Number(val("round") || 0)),
  code: () => flows.restoreSecrets(app(), roundId(), val("code")).then(() => "restored"),
  async picture() {
    const r = await reads.round(roundId());
    const me = r.members.find((m) => m.addr === app().wallet.address);
    if (!me?.keepsake) throw new Problem("missing", "No keepsake yet.");
    const { svg } = await keepsakePicture(rpc, cfg.realm, me.keepsake);
    $("picture").innerHTML = svg;
    return `${svg.length} bytes`;
  },
  async ics() {
    const r = await reads.round(roundId());
    const blob = new Blob([roundCalendar(r, `${location.origin}/r/${r.id}`, Math.floor(Date.now() / 1000))], { type: "text/calendar" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `blind-hat-${r.id}.ics` });
    a.click();
    return a.download;
  },
};

document.body.addEventListener("click", async (e) => {
  const act = (e.target as HTMLElement).dataset.act;
  if (!act || !actions[act]) return;
  log(`${act}…`);
  try {
    const out = await actions[act]();
    log(`${act}: ${typeof out === "string" ? out : JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? String(v) : v))}`);
  } catch (err) {
    log(`${act} failed${err instanceof Problem ? ` (${err.kind})` : ""}: ${(err as Error).message}`);
  }
  void refresh();
});

watch(rpc, cfg.realm, {
  every: 2000,
  onRounds: (ids) => {
    if (ids.includes(Number(val("round")))) void refresh();
  },
  onError: () => {},
});
void refresh();
