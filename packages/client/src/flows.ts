// One function per thing a person does. Each reads the round fresh, checks
// what the realm would refuse (so nobody is asked to sign a call that cannot
// land), does the work, sends the call and reports in plain words. The realm
// still decides: these checks only mirror its rules, and a refusal from the
// chain is shown in the realm's own words.
import { type MemberView, type RoundView, activeMembers, isAddress, requestArgs, restoreArgs } from "@blind-hat/chain";
import { type LinkKey, newLinkKey, signRequest, toBase64 } from "@blind-hat/crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Backend } from "./backend.ts";
import { type Config, type Timing, REALM_TIMING } from "./config.ts";
import { Problem } from "./errors.ts";
import { isDetective } from "./notify.ts";
import type { CryptoJobs, JobContext, OnProgress } from "./jobs.ts";
import { keepLinks, linkKeyHex, linkUrl } from "./links.ts";
import type { Reads } from "./reads.ts";
import { type RoundSecret, loadSecret, needSecret, newRoundSecret, nextSalt, recoveryCode, restoreFromCode, saltFor, saveSecret } from "./secrets.ts";
import type { CallResult, Signer } from "./signer.ts";
import type { Vault } from "./vault.ts";

/** What the flows need. The app builds one per connected wallet. */
export interface App {
  cfg: Config;
  reads: Reads;
  backend: Backend | null;
  vault: Vault;
  jobs: CryptoJobs;
  /** The wallet itself (Adena, or a key in Node): signs calls that move coins and anything the quick signer cannot. */
  wallet: Signer;
  /** The browser's session key, for the steps that should not need a popup; null to use the wallet. */
  quick: Signer | null;
  log?: (line: string) => void;
}

// The realm's limits (realms/blindhat), mirrored for pre-checks.
export const LIMITS = {
  title: 80,
  rules: 1000,
  name: 40,
  wish: 280,
  nickname: 40,
  wishlist: 1000,
  minMembers: 4,
} as const;

const enc = new TextEncoder();
const bytes = (s: string): number => enc.encode(s).length;

const refuse = (message: string): never => {
  throw new Problem("precheck", message);
};

function checkText(s: string, max: number, what: string, empty: boolean): void {
  if (bytes(s) > max) refuse(`The ${what} is too long: at most ${max} bytes.`);
  if (!empty && s.length === 0) refuse(`The ${what} is empty.`);
}

function checkDates(d: Dates): void {
  if (!(d.registerBy <= d.drawBy && d.drawBy <= d.exchangeAt)) refuse("Dates must run register by, draw by, then exchange day.");
  if (d.revealAt !== 0 && d.revealAt < d.exchangeAt) refuse("Reveal night must not be before exchange day.");
}

const memberOf = (r: RoundView, who: string): MemberView | undefined => r.members.find((m) => m.addr === who);

function mustLive(r: RoundView): void {
  if (r.cancelled) refuse("This round was cancelled.");
}

function mustHost(r: RoundView, who: string): void {
  if (r.host !== who) refuse("Only the host can do this.");
}

function mustNotStarted(r: RoundView): void {
  if (r.startedAt !== 0) refuse("The round has started.");
}

function mustInviting(r: RoundView, now: number): void {
  mustLive(r);
  mustNotStarted(r);
  if (now > r.registerBy) refuse("Registration has closed.");
}

function mustChangeHat(r: RoundView): void {
  mustLive(r);
  mustNotStarted(r);
  if (r.waiting) refuse("The hat is waiting for a wind-back to be restored. It is usually restored within a minute.");
}

function mustDrawnMember(r: RoundView, who: string): MemberView {
  mustLive(r);
  if (r.roundSeed === "") refuse("The draw is not finished.");
  const m = memberOf(r, who);
  if (!m || m.out !== "") refuse("You are not a member of this round.");
  return m!;
}

const now = async (app: App): Promise<number> => (await app.reads.latest()).time;

const ctxOf = (app: App, r: RoundView, caller: string): JobContext => ({
  chainId: app.cfg.chainId,
  realm: app.cfg.realm,
  round: r.id,
  caller,
  step: r.step,
  redraws: r.redraws,
});

const call = (app: App, signer: Signer, func: string, args: string[], send?: string, onSent?: (hash: string) => void): Promise<CallResult> => {
  app.log?.(`${func} from ${signer.kind}`);
  return signer.call({ pkg: app.cfg.realm, func, args, ...(send ? { send } : {}), ...(onSent ? { onSent } : {}) });
};

/** Sends with the session key when there is one, and with the wallet when the key cannot sign it. */
async function quickCall(app: App, func: string, args: string[]): Promise<CallResult> {
  if (!app.quick) return call(app, app.wallet, func, args);
  try {
    return await call(app, app.quick, func, args);
  } catch (e) {
    if (e instanceof Problem && e.kind === "refused" && /^This browser's signing key/.test(e.message)) {
      app.log?.(`${e.message} Asking the wallet instead.`);
      return call(app, app.wallet, func, args);
    }
    throw e;
  }
}

/**
 * A hat change is bound to the round's step. If someone else changed the hat
 * while this one was being worked out, the realm refuses it; work it out once
 * more on the new hat.
 */
async function hatChange<T>(app: App, id: number, attempt: (r: RoundView) => Promise<T>): Promise<T> {
  const r = await app.reads.round(id);
  try {
    return await attempt(r);
  } catch (e) {
    if (!(e instanceof Problem) || e.kind !== "refused") throw e;
    const again = await app.reads.round(id);
    if (again.step === r.step && again.hatHash === r.hatHash) throw e;
    app.log?.("The hat changed while yours was being worked out. Working it out again.");
    return attempt(again);
  }
}

/**
 * The checking service has found a fault that no flag has removed yet. A card
 * added now would be wound back with the cheat, so wait for the flag.
 */
async function mustHaveNoPendingFault(app: App, id: number): Promise<void> {
  const c = await app.reads.checks(id);
  if (!c) return;
  if ([...c.checks.changes, ...c.checks.opens].some((x) => x.status === "failed")) {
    refuse("A check found a fault in this round. The flag that removes it should land within a minute or two; try again then.");
  }
}

const roundAt = (app: App, id: number) => ({ chainId: app.cfg.chainId, realm: app.cfg.realm, round: id, wallet: app.wallet.address });

// --- Creating and inviting

export interface Dates {
  registerBy: number;
  drawBy: number;
  exchangeAt: number;
  /** 0 for no reveal night. */
  revealAt: number;
}

export interface NewRound extends Dates {
  occasion: string;
  /** "" for the occasion's default design. */
  design?: string;
  /** "" lets the round seed pick. */
  theme?: string;
  title: string;
  rules?: string;
  /** ugnot sent to each invited or approved wallet. */
  starter: bigint;
  /** ugnot for the gas pot: starters and relay fees. */
  gasPot: bigint;
  /** ugnot for the Detective pot; needs a reveal night. */
  detective?: bigint;
  referrer?: string;
}

/** The number of the round a Create made, from its result. */
export function roundIdOf(res: CallResult): number {
  const ev = res.events.find((e) => e.type === "Create");
  const id = Number(ev?.attrs.id ?? /\((\d+) uint64\)/.exec(res.data)?.[1]);
  if (!Number.isSafeInteger(id) || id < 1) throw new Problem("refused", "The round was made, but its number could not be read. Look for it under your rounds.");
  return id;
}

/** A round's Create arguments, in the realm's order. */
export const createArgs = (n: NewRound): string[] => [
  n.occasion,
  n.design ?? "",
  n.theme ?? "",
  n.title,
  n.rules ?? "",
  String(n.registerBy),
  String(n.drawBy),
  String(n.exchangeAt),
  String(n.revealAt),
  String(n.starter),
  String(n.detective ?? 0n),
  n.referrer ?? "",
];

/** The coins a Create carries: both pots. */
export function createCoins(n: NewRound): string {
  const sent = n.gasPot + (n.detective ?? 0n);
  return sent > 0n ? `${sent}ugnot` : "";
}

/** onSent hears the transaction's hash before it lands, so a page can find the round again if the wait is cut short. */
export async function createRound(app: App, n: NewRound, onSent?: (hash: string) => void): Promise<{ id: number; tx: string }> {
  const t = await now(app);
  const detective = n.detective ?? 0n;
  checkText(n.title, LIMITS.title, "title", false);
  checkText(n.rules ?? "", LIMITS.rules, "rules", true);
  if (n.theme && !/^[a-z0-9-]{1,24}$/.test(n.theme)) refuse("The theme must be 1 to 24 characters of a-z, 0-9 and -.");
  if (n.registerBy <= t) refuse("Register by must be in the future.");
  checkDates(n);
  if (n.starter < 0n || n.gasPot < 0n || detective < 0n) refuse("The amounts do not add up.");
  if (detective > 0n && n.revealAt === 0) refuse("A Detective pot needs a reveal night.");
  const referrer = n.referrer ?? "";
  if (referrer && (!isAddress(referrer) || referrer === app.wallet.address)) refuse("The referrer must be a valid wallet other than yours.");
  const d = await app.reads.designs();
  if (!d.occasions.some((o) => o.key === n.occasion)) refuse("That occasion is not on the list.");

  const res = await call(app, app.wallet, "Create", createArgs(n), createCoins(n), onSent);
  const id = roundIdOf(res);
  await app.reads.remember(app.wallet.address, id);
  return { id, tx: res.hash };
}

export async function setDates(app: App, id: number, d: Dates): Promise<string> {
  const r = await app.reads.round(id);
  const t = await now(app);
  mustHost(r, app.wallet.address);
  mustLive(r);
  if ((r.revealAt === 0) !== (d.revealAt === 0)) refuse("Reveal night cannot be turned on or off.");
  const moves: [string, number, number][] = [
    ["register by", r.registerBy, d.registerBy],
    ["draw by", r.drawBy, d.drawBy],
    ["exchange day", r.exchangeAt, d.exchangeAt],
    ["reveal night", r.revealAt, d.revealAt],
  ];
  for (const [name, old, next] of moves) {
    if (next === old) continue;
    if (next < old) refuse(`Dates can only move later: ${name}.`);
    if (old <= t) refuse(`This date has passed and cannot change: ${name}.`);
  }
  checkDates(d);
  return (await call(app, app.wallet, "SetDates", [String(id), String(d.registerBy), String(d.drawBy), String(d.exchangeAt), String(d.revealAt)])).hash;
}

export async function setLook(app: App, id: number, design: string, theme: string): Promise<string> {
  const r = await app.reads.round(id);
  mustHost(r, app.wallet.address);
  mustLive(r);
  if (r.startedAt !== 0) refuse("The look is fixed from Start.");
  return (await call(app, app.wallet, "SetLook", [String(id), design, theme])).hash;
}

export async function cancelRound(app: App, id: number): Promise<string> {
  const r = await app.reads.round(id);
  mustHost(r, app.wallet.address);
  mustLive(r);
  if ((await now(app)) >= r.exchangeAt) refuse("A round cannot be cancelled from exchange day on.");
  return (await call(app, app.wallet, "Cancel", [String(id)])).hash;
}

export interface Invited {
  tx: string;
  /** One link per link key made, to share one person each. */
  links: string[];
}

/**
 * Invites wallets by address and makes `links` single-use links. Each invited
 * wallet gets the round's starter amount from the gas pot. The links are kept
 * in this browser so the host can copy them again.
 */
export async function invite(app: App, id: number, wallets: string[], links: number, base: string, onSent?: (hash: string) => void): Promise<Invited> {
  const r = await app.reads.round(id);
  const t = await now(app);
  mustHost(r, app.wallet.address);
  mustInviting(r, t);
  const list = [...new Set(wallets.map((w) => w.trim()).filter(Boolean))];
  for (const w of list) {
    if (!isAddress(w)) refuse(`Not a wallet address: ${w}`);
    if (memberOf(r, w)?.out) refuse(`That wallet was removed from this round: ${w}`);
  }
  if (list.length === 0 && links === 0) refuse("Add a wallet address or ask for at least one link.");
  const keys: LinkKey[] = Array.from({ length: links }, () => newLinkKey());
  const packed = new Uint8Array(32 * keys.length);
  keys.forEach((k, i) => packed.set(k.publicKey, 32 * i));
  // Kept before sending, so a closed tab never loses a link the realm knows.
  await keepLinks(app.vault, app.cfg.chainId, app.cfg.realm, id, keys, t);
  const res = await call(app, app.wallet, "Invite", [String(id), list.join("\n"), toBase64(packed)], "", onSent);
  return { tx: res.hash, links: keys.map((k) => linkUrl(base, id, k)) };
}

/** What a link joiner sends: through their own wallet when it can pay, else through the checking service. */
export async function requestToJoin(app: App, id: number, key: LinkKey, name: string): Promise<{ tx: string; relayed: boolean }> {
  const r = await app.reads.round(id);
  const t = await now(app);
  const who = app.wallet.address;
  mustInviting(r, t);
  checkText(name, LIMITS.name, "name", false);
  const link = r.links.find((l) => l.key === linkKeyHex(key));
  if (!link) refuse("This link is not part of the round.");
  if (link!.state !== "open") refuse("This link has been used.");
  if (memberOf(r, who)?.out) refuse("That wallet was removed from this round.");
  if (r.invited.some((i) => i.addr === who) || r.requests.some((q) => q.addr === who)) refuse("This wallet is already invited or has asked.");

  const ref = { chainId: app.cfg.chainId, realm: app.cfg.realm, round: BigInt(id) };
  const sig = signRequest(key.secretKey, ref, who, name);
  await app.reads.remember(who, id);
  const balance = await app.reads.balance(who).catch(() => 0n);
  // A Request measured 13.1–13.3M gas; a wallet holding twice the relay fee can pay its own.
  if (balance >= BigInt(r.relayFee) * 2n || !app.backend) {
    if (balance === 0n && !app.backend) refuse("This wallet holds no GNOT, and no checking service is set up to send the request for you.");
    const res = await call(app, app.wallet, "Request", requestArgs(id, who, name, key.publicKey, sig));
    return { tx: res.hash, relayed: false };
  }
  if (r.gasPot < r.relayFee) refuse("The round's gas pot cannot pay for sending your request. Ask the host to top it up, or fund your wallet.");
  const tx = await app.backend.relay({ round: id, who, name, linkKey: key.publicKey, sig });
  return { tx, relayed: true };
}

export async function approve(app: App, id: number, who: string): Promise<string> {
  return answer(app, id, who, "Approve");
}

export async function decline(app: App, id: number, who: string): Promise<string> {
  return answer(app, id, who, "Decline");
}

async function answer(app: App, id: number, who: string, func: "Approve" | "Decline"): Promise<string> {
  const r = await app.reads.round(id);
  mustHost(r, app.wallet.address);
  mustInviting(r, await now(app));
  if (!r.requests.some((q) => q.addr === who && q.status === "pending")) refuse("There is no pending request from that wallet.");
  return (await call(app, app.wallet, func, [String(id), who])).hash;
}

// --- The hat

export interface Registered {
  tx: string;
  /** Shown once, the first time this browser makes the round's secrets. */
  recoveryCode: string | null;
}

/**
 * Puts the wallet's card in the hat: lock every card, add yours, mix, prove.
 * The secrets are saved before anything is sent.
 */
export async function register(app: App, id: number, name: string, wish: string, onProgress?: OnProgress): Promise<Registered> {
  const who = app.wallet.address;
  checkText(name, LIMITS.name, "name", false);
  checkText(wish, LIMITS.wish, "wish", true);
  // Whether this wallet is not in the round yet: only then is the code shown, even when an earlier try made the secret and failed to send.
  let first = false;
  const tx = await hatChange(app, id, async (r) => {
    const t = await now(app);
    mustChangeHat(r);
    const m = memberOf(r, who);
    first = !m;
    if (!m) {
      if (!r.invited.some((i) => i.addr === who)) refuse("This wallet is not invited to this round.");
      if (t > r.registerBy) refuse("Registration has closed.");
    } else if (m.out !== "") refuse("This wallet is no longer in this round.");
    else if (m.joinPos >= 0) refuse("Your card is already in the hat.");
    await mustHaveNoPendingFault(app, id);

    let secret = await loadSecret(app.vault, roundAt(app, id));
    if (!secret) {
      secret = newRoundSecret(roundAt(app, id), t);
      await saveSecret(app.vault, secret);
    }
    const salt = nextSalt(secret, m?.saltHash ?? "");
    const { hat, proof } = await app.jobs.join(ctxOf(app, r, who), app.reads.hat(r), secret, onProgress);
    onProgress?.({ step: "Sending your card" });
    return (await quickCall(app, "Join", [String(id), name, wish, toBase64(sha256(salt)), toBase64(hat), toBase64(proof)])).hash;
  });
  await app.reads.remember(who, id);
  const secret = await needSecret(app.vault, roundAt(app, id));
  return { tx, recoveryCode: first ? recoveryCode(secret) : null };
}

/** The recovery code of the secrets this browser holds for a round, for a join that landed though the page said otherwise. */
export async function myRecoveryCode(app: App, id: number): Promise<string> {
  return recoveryCode(await needSecret(app.vault, roundAt(app, id)));
}

/** Mixes the hat again, which a wind-back or redraw asks of members whose card stayed in. */
export async function mix(app: App, id: number, onProgress?: OnProgress): Promise<string> {
  const who = app.wallet.address;
  return hatChange(app, id, async (r) => {
    mustChangeHat(r);
    const m = memberOf(r, who);
    if (!m || m.out !== "" || !m.owesMix) refuse("You do not owe a mix.");
    await mustHaveNoPendingFault(app, id);
    const secret = await needSecret(app.vault, roundAt(app, id));
    const salt = nextSalt(secret, m!.saltHash);
    const { hat, proof } = await app.jobs.mix(ctxOf(app, r, who), app.reads.hat(r), onProgress);
    onProgress?.({ step: "Sending the mixed hat" });
    return (await quickCall(app, "Mix", [String(id), toBase64(sha256(salt)), toBase64(hat), toBase64(proof)])).hash;
  });
}

/** Takes the wallet's card out of the hat before Start. */
export async function leave(app: App, id: number, onProgress?: OnProgress): Promise<string> {
  const who = app.wallet.address;
  return hatChange(app, id, async (r) => {
    mustChangeHat(r);
    const m = memberOf(r, who);
    if (!m || m.out !== "" || m.joinPos < 0) refuse("Your card is not in the hat.");
    const secret = await needSecret(app.vault, roundAt(app, id));
    const { hat, proof } = await app.jobs.leave(ctxOf(app, r, who), app.reads.hat(r), secret, onProgress);
    onProgress?.({ step: "Sending the hat without your card" });
    return (await quickCall(app, "Leave", [String(id), toBase64(hat), toBase64(proof)])).hash;
  });
}

/** The host takes someone out before Start; a member whose card is in is asked to leave first. */
export async function remove(app: App, id: number, who: string): Promise<string> {
  const r = await app.reads.round(id);
  mustHost(r, app.wallet.address);
  mustLive(r);
  mustNotStarted(r);
  const m = memberOf(r, who);
  if (m?.out) refuse("They are already out of this round.");
  if (!m && !r.invited.some((i) => i.addr === who) && !r.requests.some((q) => q.addr === who)) refuse("That wallet is not in this round.");
  return (await call(app, app.wallet, "Remove", [String(id), who])).hash;
}

/** The host winds the hat back past someone who was asked to leave and did not. */
export async function windBack(app: App, id: number, who: string): Promise<string> {
  const r = await app.reads.round(id);
  mustHost(r, app.wallet.address);
  mustLive(r);
  mustNotStarted(r);
  const m = memberOf(r, who);
  if (!m || m.joinPos < 0) refuse("Their card is not in the hat.");
  return (await call(app, app.wallet, "WindBack", [String(id), who])).hash;
}

/** Sends the hat a waiting wind-back needs. Anyone may; the checking service usually does it first. */
export async function restore(app: App, id: number): Promise<string> {
  const r = await app.reads.round(id);
  mustLive(r);
  if (!r.waiting) refuse("No wind-back is waiting.");
  let hat = app.backend ? await app.backend.hat(id, r.want).catch(() => null) : null;
  if (!hat) {
    const { blockSource, fillHatBook, roundRef } = await import("@blind-hat/chain");
    const book = await fillHatBook(roundRef(app.cfg.chainId, app.cfg.realm, id), r, blockSource(app.reads.blocks, app.cfg.realm, id));
    hat = book.get(r.want) ?? null;
  }
  if (!hat) throw new Problem("missing", "The hat the wind-back needs was not found in the round's history.");
  return (await call(app, app.quick ?? app.wallet, "Restore", restoreArgs(id, hat))).hash;
}

/** Why Start would be refused now, or null when it can go ahead. */
export function startProblem(r: RoundView, t: number, timing: Timing = REALM_TIMING): string | null {
  if (r.cancelled) return "This round was cancelled.";
  if (r.startedAt !== 0) return "The round has started.";
  if (r.waiting) return "The hat is waiting for a wind-back to be restored.";
  const act = activeMembers(r);
  if (act.length < LIMITS.minMembers) return "A round needs at least four members.";
  const owing = act.find((m) => !m.done);
  if (owing) return `${owing.name || owing.addr} still has to register again.`;
  const cards = cardsIn(r);
  if (cards !== act.length) return "The hat does not hold one card per member.";
  const wait = r.lastChange + timing.checkWindow - t;
  if (wait > 0) return `The hat changed less than ${Math.round(timing.checkWindow / 60)} minutes ago. Wait ${Math.ceil(wait / 60)} more minutes for the checks.`;
  if (r.drawBy - t < timing.drawLead) return "Draw by must be at least a day after Start. Move it later first.";
  return null;
}

/** How many cards the hat holds: one per member whose card is in and not taken out. */
const cardsIn = (r: RoundView): number => activeMembers(r).filter((m) => m.joinPos >= 0).length;

export async function start(app: App, id: number): Promise<string> {
  const r = await app.reads.round(id);
  mustHost(r, app.wallet.address);
  const p = startProblem(r, await now(app), app.cfg.timing);
  if (p) refuse(p);
  return (await call(app, app.wallet, "Start", [String(id)])).hash;
}

/** After a missed "draw by": takes out whoever did not open and sets a new one. */
export async function redraw(app: App, id: number, drawBy: number): Promise<string> {
  const r = await app.reads.round(id);
  const t = await now(app);
  mustHost(r, app.wallet.address);
  mustLive(r);
  if (r.startedAt === 0 || r.roundSeed !== "") refuse("Only a started round that is missing opens can be redrawn.");
  if (t <= r.drawBy) refuse("Draw by has not passed yet.");
  if (drawBy <= t || drawBy > r.exchangeAt) refuse("The new draw by must be in the future and not after exchange day.");
  return (await call(app, app.wallet, "Redraw", [String(id), String(drawBy)])).hash;
}

// --- After Start

/** Sends this wallet's open pieces: the one visit after Start. */
export async function open(app: App, id: number, onProgress?: OnProgress): Promise<string> {
  const who = app.wallet.address;
  const r = await app.reads.round(id);
  mustLive(r);
  if (r.startedAt === 0) refuse("The round has not started.");
  const m = memberOf(r, who);
  if (!m || m.out !== "") refuse("You are not a member of this round.");
  if (m!.opened) refuse("You have opened already.");
  await mustHaveNoPendingFault(app, id);
  const secret = await needSecret(app.vault, roundAt(app, id));
  const salt = saltFor(secret, m!.saltHash);
  if (!salt) throw new Problem("missing", "The secrets in this browser are not the ones you registered with. Restore them from your recovery code.");
  const pieces = await app.jobs.open(ctxOf(app, r, who), app.reads.hat(r), secret, onProgress);
  onProgress?.({ step: "Sending your pieces" });
  return (await quickCall(app, "Open", [String(id), toBase64(salt), toBase64(pieces)])).hash;
}

export interface Recipient {
  addr: string;
  name: string;
  wish: string;
}

const recipientKey = (app: App, r: RoundView) => `bh1:recipient:${app.cfg.chainId}:${app.cfg.realm}:${app.wallet.address}:${r.id}:${r.redraws}`;

/**
 * Who this wallet gives to, once everyone has opened. Read from every
 * member's pieces and this browser's secret; nobody else can work it out.
 * Kept in this browser after the first read.
 */
export async function recipient(app: App, id: number, onProgress?: OnProgress): Promise<Recipient | null> {
  const r = await app.reads.round(id);
  const me = memberOf(r, app.wallet.address);
  if (!me || me.out !== "") refuse("You are not a member of this round.");
  if (r.roundSeed === "") refuse("Not everyone has opened yet.");
  const cached = await app.vault.get(recipientKey(app, r));
  const fill = (addr: string): Recipient | null => {
    const m = memberOf(r, addr);
    return m ? { addr, name: m.name, wish: m.wish } : null;
  };
  if (cached) return fill(cached);
  const secret = await needSecret(app.vault, roundAt(app, id));
  onProgress?.({ step: "Reading everyone's pieces" });
  const { members, pieces } = await app.reads.openPieces(r);
  onProgress?.({ step: "Reading the name on your card" });
  const ref = { chainId: app.cfg.chainId, realm: app.cfg.realm, round: id };
  const addr = await app.jobs.recipient(ref, app.reads.hat(r), secret, pieces, activeMembers(r).map((m) => m.addr));
  if (members.length !== activeMembers(r).length) app.log?.("Some members' pieces were missing.");
  if (!addr) return null;
  await app.vault.put(recipientKey(app, r), addr);
  return fill(addr);
}

export async function guess(app: App, id: number, santa: string): Promise<string> {
  const r = await app.reads.round(id);
  const m = mustDrawnMember(r, app.wallet.address);
  const t = await now(app);
  if (r.revealAt === 0 || t < r.exchangeAt || t >= r.revealAt) refuse("Guesses run from exchange day until reveal night.");
  const g = memberOf(r, santa);
  if (!g || g.out !== "" || santa === m.addr) refuse("Guess another member of this round.");
  return (await quickCall(app, "Guess", [String(id), santa])).hash;
}

/** Shows which card is this wallet's, from reveal night on. */
export async function reveal(app: App, id: number): Promise<string> {
  const who = app.wallet.address;
  const r = await app.reads.round(id);
  const m = mustDrawnMember(r, who);
  if (r.revealAt === 0 || (await now(app)) < r.revealAt) refuse("Reveals open on reveal night.");
  if (m.card >= 0) refuse("You have revealed already.");
  const secret = await needSecret(app.vault, roundAt(app, id));
  const { proof } = await app.jobs.reveal(ctxOf(app, r, who), app.reads.hat(r), secret);
  return (await quickCall(app, "Reveal", [String(id), toBase64(proof)])).hash;
}

/** Mints the keepsake without guessing or revealing. */
export async function keep(app: App, id: number): Promise<string> {
  const r = await app.reads.round(id);
  const m = mustDrawnMember(r, app.wallet.address);
  if ((await now(app)) < r.exchangeAt) refuse("Keepsakes are made from exchange day.");
  if (m.keepsake !== "") refuse("You have your keepsake already.");
  return (await quickCall(app, "Keep", [String(id)])).hash;
}

/** A Detective's share of the pot, from a week after reveal night, for a week. */
export async function claimPrize(app: App, id: number): Promise<string> {
  const r = await app.reads.round(id);
  mustLive(r);
  const t = await now(app);
  const { prizeAfter, prizeWindow } = app.cfg.timing;
  if (r.revealAt === 0 || t < r.revealAt + prizeAfter || t >= r.revealAt + prizeAfter + prizeWindow) {
    refuse("Prizes can be claimed from a week after reveal night, for a week.");
  }
  const m = memberOf(r, app.wallet.address);
  const won = r.prizeFixed ? r.winners.includes(app.wallet.address) && r.share > 0 : r.detectivePot > 0 && isDetective(r, app.wallet.address);
  if (!won) refuse("You have no prize in this round.");
  if (m?.claimed) refuse("You have claimed your prize.");
  return (await call(app, app.wallet, "ClaimPrize", [String(id)])).hash;
}

/** The host takes back what is left in the pots once the round has ended or was cancelled. */
export async function refund(app: App, id: number): Promise<string> {
  const r = await app.reads.round(id);
  mustHost(r, app.wallet.address);
  const end = r.revealAt === 0 ? r.exchangeAt : r.revealAt + app.cfg.timing.prizeAfter + app.cfg.timing.prizeWindow;
  if (!r.cancelled && (await now(app)) < end) refuse("The round has not ended yet.");
  if (r.gasPot + r.detectivePot === 0) refuse("Nothing is left to refund.");
  return (await call(app, app.wallet, "Refund", [String(id)])).hash;
}

// --- Wallet-level

export async function claimAward(app: App, key: string, round = 0): Promise<string> {
  const w = await app.reads.wallet(app.wallet.address);
  // An award is one token per wallet and key.
  if (w.awards.some((a) => a.key === key)) refuse("You hold that award already.");
  return (await call(app, app.wallet, "ClaimAward", [key, String(round)])).hash;
}

export async function setProfile(app: App, nickname: string, wishlist: string): Promise<string> {
  checkText(nickname, LIMITS.nickname, "nickname", true);
  checkText(wishlist, LIMITS.wishlist, "wishlist", true);
  return (await call(app, app.wallet, "SetProfile", [nickname, wishlist])).hash;
}

/** Restores the round's secrets in this browser from the recovery code shown at registration. */
export async function restoreSecrets(app: App, id: number, code: string): Promise<RoundSecret> {
  const s = restoreFromCode(code, roundAt(app, id), await now(app));
  const r = await app.reads.round(id);
  const m = memberOf(r, app.wallet.address);
  if (m && m.saltHash && !saltFor(s, m.saltHash)) refuse("That recovery code is for another registration in this round.");
  await saveSecret(app.vault, s);
  await app.reads.remember(app.wallet.address, id);
  return s;
}

/** Whether this browser holds the secrets the wallet registered with in this round. */
export async function holdsSecrets(app: App, r: RoundView): Promise<boolean> {
  const s = await loadSecret(app.vault, roundAt(app, r.id));
  const m = memberOf(r, app.wallet.address);
  if (!s) return false;
  return !m || !m.saltHash || saltFor(s, m.saltHash) !== null;
}

/** sha256 of bytes as hex, for comparing with the realm's hashes. */
export const hashHex = (b: Uint8Array): string => bytesToHex(sha256(b));
