// The practice round: a whole round in the browser, with no wallet and no
// chain. A local table stands in for the realm, and the people around it use
// the real flows and the real crypto: every shuffle is checked by the shared
// checker and every open by checkOpen, as the checking service would, and the
// reveal proof is checked as the realm checks it.
//
// This is the one place the app mirrors the realm's rules (realms/blindhat).
// It decides nothing real: the round, the addresses and the ornament exist
// only in this tab. The flow tests run against the same table, so a rule the
// flows rely on cannot drift here without a test failing.
import {
  type ChangeView,
  type MemberView,
  type RoundView,
  type Rpc,
  checkChange,
  checkOpen,
  emptyHatBytes,
  fromHex,
  hatHashBytes,
  roundRef,
  testAddress,
} from "@blind-hat/chain";
import { decodeHat, decodeJoinProof, decodePoint, decodeReveal, encodePoint, fromBase64, toBase64, verifyReveal } from "@blind-hat/crypto";
import { type Input, birthday2026, secretSanta2026 } from "@blind-hat/ornament";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { type Config, makeConfig } from "./config.ts";
import { Problem } from "./errors.ts";
import * as flows from "./flows.ts";
import type { App } from "./flows.ts";
import type { CryptoJobs, OnProgress } from "./jobs.ts";
import { isDetective } from "./notify.ts";
import { Reads } from "./reads.ts";
import type { Signer } from "./signer.ts";
import { Store } from "./store.ts";
import { type Vault, memoryVault } from "./vault.ts";

/**
 * Where the practice round says it lives. Only proof contexts use it: nothing
 * is sent anywhere, and the chain id names no network.
 */
export const PRACTICE_CONFIG: Config = makeConfig({ network: "local", chainId: "blindhat-practice", realm: "gno.land/r/practice/blindhat" });

/** The occasions a practice round can be, with the design each draws its ornament from. */
export const PRACTICE_OCCASIONS = [
  { key: "secret-santa", label: "Secret Santa", default: secretSanta2026.id },
  { key: "birthday", label: "Birthday", default: birthday2026.id },
] as const;

export interface Sent {
  who: string;
  func: string;
  args: string[];
  send: string;
}

const hex = (b: Uint8Array): string => bytesToHex(b);

/** The ornament seed's label, apart from the realm's, so a practice ornament never repeats a real one. */
const PRACTICE_SEED = "blindhat/practice/keepsake";

/**
 * The realm's happy path, and its refusals for the steps a practice round or a
 * flow test can reach. Each call is applied at once, one block per call.
 */
export class PracticeTable {
  readonly cfg: Config;
  time: number;
  height = 1;
  nextId = 0;
  readonly rounds = new Map<number, RoundView>();
  readonly hats = new Map<number, Uint8Array>();
  readonly pieces = new Map<string, Uint8Array>();
  readonly balances = new Map<string, bigint>();
  readonly sent: Sent[] = [];
  /** Runs before a call is applied, for tests that change the table in between. */
  before: ((s: Sent) => void) | null = null;

  constructor(cfg: Config = PRACTICE_CONFIG, time = 1_000_000) {
    this.cfg = cfg;
    this.time = time;
  }

  round(id: number): RoundView {
    const r = this.rounds.get(id);
    if (!r) throw new Problem("missing", `There is no round ${id}.`);
    return r;
  }

  signer(who: string, kind: Signer["kind"] = "key"): Signer {
    return {
      kind,
      address: who,
      call: async (c) => {
        const s = { who, func: c.func, args: c.args, send: c.send ?? "" };
        this.before?.(s);
        this.sent.push(s);
        const data = this.apply(s);
        this.height++;
        return { hash: `tx${this.height}`, height: this.height, gasUsed: 1n, events: data.events, data: data.data };
      },
    };
  }

  reads(vault: Vault = memoryVault()): Reads {
    const table = this;
    return new (class extends Reads {
      override async round(id: number) {
        return table.view(id);
      }
      override async latest() {
        return { height: table.height, time: table.time };
      }
      override async designs() {
        return { occasions: PRACTICE_OCCASIONS.map((o) => ({ ...o })), designs: [], awards: [] };
      }
      override async balance(addr: string) {
        return table.balances.get(addr) ?? 0n;
      }
      override async checks() {
        return null;
      }
      override async openPieces(r: RoundView) {
        const members = r.members.filter((m) => m.out === "" && m.opened);
        return { members, pieces: members.map((m) => table.pieces.get(`${r.id}:${m.addr}`)!) };
      }
    })(this.cfg, {} as Rpc, null, vault);
  }

  /** A copy of the round as the realm's JSON would show it now, its phase included. */
  view(id: number): RoundView {
    const r = structuredClone(this.round(id));
    r.phase = this.phase(r);
    return r;
  }

  /** The realm's phase names (render.gno), from the table's clock. */
  private phase(r: RoundView): string {
    const now = this.time;
    if (r.cancelled) return "Cancelled";
    if (r.startedAt === 0) return now <= r.registerBy ? "Registering" : "Waiting to start";
    if (r.roundSeed === "") return "Opening";
    if (now < r.exchangeAt) return "Drawn";
    if (r.revealAt !== 0 && now < r.revealAt) return "Guessing";
    return "Revealing";
  }

  /** What member who's ornament is drawn from, as KeepsakeInput gives it; null before it is made. */
  keepsakeInput(id: number, who: string): Input | null {
    const r = this.round(id);
    const m = r.members.find((x) => x.addr === who);
    if (!m || m.keepsake === "") return null;
    const seed = sha256(new Uint8Array([...utf8ToBytes(PRACTICE_SEED), 0, ...fromHex(r.roundSeed), ...utf8ToBytes(who), ...utf8ToBytes(r.design)]));
    return {
      seed,
      roundSeed: fromHex(r.roundSeed),
      name: m.keptName,
      occasion: r.occasion,
      design: r.design,
      theme: r.theme,
      award: "",
      title: r.title,
      charms: charmsOf(r, who),
      facts: [
        { key: "group", value: r.members.filter((x) => x.out === "").length },
        { key: "year", value: new Date(r.exchangeAt * 1000).getUTCFullYear() },
      ],
      bare: false,
    };
  }

  private refuse(msg: string): never {
    throw new Problem("refused", msg);
  }

  private drawnMember(r: RoundView, who: string): MemberView {
    if (r.cancelled) this.refuse("This round was cancelled.");
    if (r.roundSeed === "") this.refuse("The draw is not finished.");
    const m = r.members.find((x) => x.addr === who);
    if (!m || m.out !== "") this.refuse("You are not a member of this round.");
    return m!;
  }

  /** The realm's mint: the keepsake is made the first time a member acts from exchange day. */
  private mint(r: RoundView, m: MemberView): void {
    if (m.keepsake !== "") return;
    m.keepsake = `${r.id}-${r.members.indexOf(m) + 1}`;
    m.keptName = m.name;
    m.keptAt = this.time;
  }

  private apply(s: Sent): { events: { type: string; attrs: Record<string, string> }[]; data: string } {
    const none = { events: [], data: "" };
    switch (s.func) {
      case "Create": {
        const id = ++this.nextId;
        const [occasion, design, theme, title, rules, registerBy, drawBy, exchangeAt, revealAt, starter] = s.args;
        const hat = emptyHatBytes();
        const ref = roundRef(this.cfg.chainId, this.cfg.realm, id);
        this.hats.set(id, hat);
        this.rounds.set(id, {
          id,
          host: s.who,
          occasion: occasion!,
          design: design || (PRACTICE_OCCASIONS.find((o) => o.key === occasion)?.default ?? secretSanta2026.id),
          theme: theme!,
          designPath: this.cfg.realm,
          title: title!,
          rules: rules!,
          registerBy: Number(registerBy),
          drawBy: Number(drawBy),
          exchangeAt: Number(exchangeAt),
          revealAt: Number(revealAt),
          starter: Number(starter),
          referrer: "",
          createdAt: this.time,
          cancelled: false,
          gasPot: Number(/^(\d+)ugnot$/.exec(s.send)?.[1] ?? 0),
          relayFee: 60_000,
          detectivePot: 0,
          startedAt: 0,
          roundSeed: "",
          refunded: false,
          phase: "",
          step: 0,
          redraws: 0,
          mixFrom: 0,
          waiting: false,
          want: "",
          lastChange: this.time,
          hatHash: hatHashBytes(ref, hat),
          hat: toBase64(hat),
          invited: [],
          links: [],
          requests: [],
          members: [],
          live: [],
          history: [],
          flags: [],
          winners: [],
          prizeFixed: false,
          share: 0,
        });
        return { events: [{ type: "Create", attrs: { id: String(id), host: s.who } }], data: `(${id} uint64)` };
      }
      case "Invite": {
        const r = this.round(Number(s.args[0]));
        if (r.host !== s.who) this.refuse("Only the host can do this.");
        for (const w of s.args[1]!.split("\n").filter(Boolean)) if (!r.invited.some((i) => i.addr === w)) r.invited.push({ addr: w, via: "wallet" });
        const keys = fromBase64(s.args[2]!);
        for (let at = 0; at < keys.length; at += 32) r.links.push({ key: hex(keys.subarray(at, at + 32)), state: "open" });
        return none;
      }
      case "Request": {
        const r = this.round(Number(s.args[0]));
        const [, who, name, linkKey] = s.args;
        const link = r.links.find((l) => l.key === hex(fromBase64(linkKey!)));
        if (!link || link.state !== "open") this.refuse("This link has been used.");
        link!.state = "used";
        r.requests.push({ addr: who!, name: name!, link: link!.key, status: "pending", relayer: s.who === who ? "" : s.who, at: this.time });
        return none;
      }
      case "Approve": {
        const r = this.round(Number(s.args[0]));
        const q = r.requests.find((x) => x.addr === s.args[1] && x.status === "pending");
        if (!q) this.refuse("There is no pending request from that wallet.");
        q!.status = "approved";
        r.invited.push({ addr: q!.addr, via: "link" });
        return none;
      }
      case "Join": {
        const id = Number(s.args[0]);
        const r = this.round(id);
        if (r.startedAt !== 0) this.refuse("The round has started.");
        const [, name, wish, saltHash, hatB64, proofB64] = s.args;
        const ref = roundRef(this.cfg.chainId, this.cfg.realm, id);
        const before = this.hats.get(id)!;
        const after = fromBase64(hatB64!);
        const proof = fromBase64(proofB64!);
        if (decodeHat(after).cards.length !== decodeHat(before).cards.length + 1) this.refuse("The new hat must have one card more than the current one.");
        const c: ChangeView = {
          step: r.step,
          redraws: r.redraws,
          kind: "join",
          who: s.who,
          before: r.hatHash,
          after: hatHashBytes(ref, after),
          proof: hex(sha256(proof)),
          height: this.height + 1,
          time: this.time,
        };
        const finding = checkChange(ref, c, before, proof, after);
        if (finding) this.refuse(`The checker found: ${finding.why}`);
        const keys = decodeJoinProof(proof).keys;
        r.history.push(c);
        r.live.push(c);
        const m: MemberView = {
          addr: s.who,
          name: name!,
          wish: wish!,
          x: hex(encodePoint(keys.X)),
          y: hex(encodePoint(keys.Y)),
          saltHash: hex(fromBase64(saltHash!)),
          salt: "",
          joinPos: r.live.length - 1,
          mixPos: -1,
          done: true,
          owesMix: false,
          out: "",
          asked: false,
          opened: false,
          pieces: "",
          openHeight: 0,
          guess: "",
          card: -1,
          keepsake: "",
          keptName: "",
          keptAt: 0,
          claimed: false,
        };
        const old = r.members.findIndex((x) => x.addr === s.who);
        if (old >= 0) r.members[old] = m;
        else r.members.push(m);
        this.hats.set(id, after);
        r.hat = toBase64(after);
        r.hatHash = c.after;
        r.step++;
        r.lastChange = this.time;
        return none;
      }
      case "Start": {
        const r = this.round(Number(s.args[0]));
        if (r.host !== s.who) this.refuse("Only the host can do this.");
        if (r.startedAt !== 0) this.refuse("The round has started.");
        r.startedAt = this.time;
        return none;
      }
      case "Open": {
        const id = Number(s.args[0]);
        const r = this.round(id);
        if (r.startedAt === 0) this.refuse("The round has not started.");
        const m = r.members.find((x) => x.addr === s.who && x.out === "");
        if (!m) this.refuse("You are not a member of this round.");
        if (m!.opened) this.refuse("You have opened already.");
        const salt = fromBase64(s.args[1]!);
        if (hex(sha256(salt)) !== m!.saltHash) this.refuse("The salt does not match the one you committed to.");
        const pieces = fromBase64(s.args[2]!);
        const ref = roundRef(this.cfg.chainId, this.cfg.realm, id);
        const f = checkOpen(ref, r, this.hats.get(id)!, s.who, fromHex(m!.y), pieces);
        if (f) this.refuse(`The checker found: ${f.why}`);
        this.pieces.set(`${id}:${s.who}`, pieces);
        m!.opened = true;
        m!.salt = hex(salt);
        m!.pieces = hex(sha256(pieces));
        m!.openHeight = this.height + 1;
        // As the realm: the round seed is the hash of every member's salt, in member order.
        const active = r.members.filter((x) => x.out === "");
        if (active.every((x) => x.opened)) r.roundSeed = hex(sha256(new Uint8Array(active.flatMap((x) => [...fromHex(x.salt)]))));
        return none;
      }
      case "Guess": {
        const r = this.round(Number(s.args[0]));
        const m = this.drawnMember(r, s.who);
        if (r.revealAt === 0 || this.time < r.exchangeAt || this.time >= r.revealAt) this.refuse("Guesses run from exchange day until reveal night.");
        const g = r.members.find((x) => x.addr === s.args[1]);
        if (!g || g.out !== "" || g.addr === m.addr) this.refuse("Guess another member of this round.");
        m.guess = g!.addr;
        this.mint(r, m);
        return none;
      }
      case "Reveal": {
        const id = Number(s.args[0]);
        const r = this.round(id);
        const m = this.drawnMember(r, s.who);
        if (r.revealAt === 0 || this.time < r.revealAt) this.refuse("Reveals open on reveal night.");
        if (m.card >= 0) this.refuse("You have revealed already.");
        const hat = decodeHat(this.hats.get(id)!);
        let reveal;
        try {
          reveal = decodeReveal(fromBase64(s.args[1]!));
        } catch {
          this.refuse("The reveal proof is malformed.");
        }
        if (reveal!.index < 0 || reveal!.index >= hat.cards.length) this.refuse("The reveal proof is malformed.");
        const ctx = { ...roundRef(this.cfg.chainId, this.cfg.realm, id), caller: s.who, step: r.step, redraws: r.redraws };
        if (!verifyReveal(ctx, hat, decodePoint(fromHex(m.x)), reveal!)) this.refuse("The reveal proof does not hold.");
        m.card = reveal!.index;
        this.mint(r, m);
        return none;
      }
      case "Keep": {
        const r = this.round(Number(s.args[0]));
        const m = this.drawnMember(r, s.who);
        if (this.time < r.exchangeAt) this.refuse("Keepsakes are made from exchange day.");
        if (m.keepsake !== "") this.refuse("You have your keepsake already.");
        this.mint(r, m);
        return none;
      }
      case "SetProfile":
        return none;
      default:
        this.refuse(`The practice table does not know ${s.func}.`);
    }
  }
}

/**
 * The charms on a member's ornament, live as the realm works them out: the
 * Detective named their giver, the Ghost's recipient guessed someone else, and
 * the host ran the round.
 */
export function charmsOf(r: RoundView, who: string): Input["charms"] {
  const out: Input["charms"][number][] = [];
  const active = r.members.filter((m) => m.out === "");
  const m = active.find((x) => x.addr === who);
  if (!m) return out;
  if (isDetective(r, who)) out.push("detective");
  if (m.card >= 0) {
    const to = active.find((x) => x.card === (m.card + 1) % active.length);
    if (to && to.guess !== "" && to.guess !== who) out.push("ghost");
  }
  if (who === r.host) out.push("host");
  return out;
}

// --- The practice round itself

export interface PracticeGuest {
  addr: string;
  name: string;
  wish: string;
}

/** The five practice guests. Their wishes are what a stranger would see on a real card. */
export const PRACTICE_GUESTS: readonly Omit<PracticeGuest, "addr">[] = [
  { name: "Ada", wish: "A good paperback. Surprise me with the genre." },
  { name: "Ben", wish: "Hot sauce, the hotter the better." },
  { name: "Chidi", wish: "Something for the garden." },
  { name: "Dina", wish: "Fancy tea or a nice mug." },
  { name: "Emil", wish: "" },
];

const DAY = 24 * 3600;
const NOW = (): number => Math.floor(Date.now() / 1000);

export interface PracticeOptions {
  /** Runs the shuffles, opens and reveals: the app's worker, or inlineJobs in Node. */
  jobs: CryptoJobs;
  occasion: string;
  /** Unix seconds the practice starts from; the table's clock moves only when told. */
  now?: number;
  /** For the guests' guesses; Math.random by default. */
  random?: () => number;
}

/**
 * One practice round: you, five guests and a host among them, on a table of
 * their own. Every step is a real flow; the guests' steps run one at a time so
 * the screens can show each as it lands.
 */
export class Practice {
  readonly table: PracticeTable;
  readonly id: number;
  /** Your practice address: made up, and only meaningful in this tab. */
  readonly you = testAddress("practice-you");
  readonly guests: readonly PracticeGuest[];
  /** The round as it stands, for the screens to subscribe to. */
  readonly round: Store<RoundView>;
  private readonly jobs: CryptoJobs;
  private readonly random: () => number;
  private readonly apps = new Map<string, App>();

  private constructor(table: PracticeTable, id: number, guests: PracticeGuest[], jobs: CryptoJobs, random: () => number) {
    this.table = table;
    this.id = id;
    this.guests = guests;
    this.jobs = jobs;
    this.random = random;
    this.round = new Store(table.view(id));
  }

  /** Sets the table: the first guest hosts a round of the occasion and invites everyone. */
  static async begin(o: PracticeOptions): Promise<Practice> {
    if (!PRACTICE_OCCASIONS.some((x) => x.key === o.occasion)) throw new Problem("precheck", "That occasion has no practice round.");
    const t = o.now ?? NOW();
    const table = new PracticeTable(PRACTICE_CONFIG, t);
    const guests = PRACTICE_GUESTS.map((g, i) => ({ ...g, addr: testAddress(`practice-guest-${i}`) }));
    const host = guests[0]!.addr;
    const hostApp = Practice.appFor(table, host, o.jobs);
    const { id } = await flows.createRound(hostApp, {
      occasion: o.occasion,
      title: "Practice round",
      registerBy: t + 7 * DAY,
      drawBy: t + 9 * DAY,
      exchangeAt: t + 14 * DAY,
      revealAt: t + 15 * DAY,
      starter: 0n,
      gasPot: 0n,
    });
    const p = new Practice(table, id, guests, o.jobs, o.random ?? Math.random);
    p.apps.set(host, hostApp);
    await flows.invite(hostApp, id, [p.you, ...guests.map((g) => g.addr)], 0, "");
    p.changed();
    return p;
  }

  private static appFor(table: PracticeTable, who: string, jobs: CryptoJobs): App {
    const vault = memoryVault();
    return { cfg: table.cfg, reads: table.reads(vault), backend: null, vault, jobs, wallet: table.signer(who), quick: null };
  }

  private app(who: string): App {
    let a = this.apps.get(who);
    if (!a) {
      a = Practice.appFor(this.table, who, this.jobs);
      this.apps.set(who, a);
    }
    return a;
  }

  private changed(): void {
    this.round.set(this.table.view(this.id));
  }

  get host(): string {
    return this.guests[0]!.addr;
  }

  /** Your card into the hat, with the real shuffle and its 80-round proof. */
  async join(name: string, wish: string, onProgress?: OnProgress): Promise<void> {
    await flows.register(this.app(this.you), this.id, name, wish, onProgress);
    this.changed();
  }

  /** The guests put their cards in, one after another. onGuest runs as each starts its shuffle. */
  async guestsJoin(onGuest?: (g: PracticeGuest) => void | Promise<void>): Promise<void> {
    for (const g of this.guests) {
      if (this.table.round(this.id).members.some((m) => m.addr === g.addr)) continue;
      await onGuest?.(g);
      await flows.register(this.app(g.addr), this.id, g.name, g.wish);
      this.changed();
    }
  }

  /** The host starts the draw once the hat has stood still for the checks. */
  async start(): Promise<void> {
    const r = this.table.round(this.id);
    if (r.startedAt !== 0) return;
    this.table.time = Math.max(this.table.time, r.lastChange + this.table.cfg.timing.checkWindow);
    await flows.start(this.app(this.host), this.id);
    this.changed();
  }

  /** Your one visit after Start: your open pieces. */
  async open(onProgress?: OnProgress): Promise<void> {
    await flows.open(this.app(this.you), this.id, onProgress);
    this.changed();
  }

  /** The guests open, one after another; the last one finishes the draw. */
  async guestsOpen(onGuest?: (g: PracticeGuest) => void | Promise<void>): Promise<void> {
    for (const g of this.guests) {
      if (this.table.round(this.id).members.find((m) => m.addr === g.addr)?.opened) continue;
      await onGuest?.(g);
      await flows.open(this.app(g.addr), this.id);
      this.changed();
    }
  }

  /** Who you give to, read from everyone's pieces and your secret, as in a real round. */
  async recipient(onProgress?: OnProgress): Promise<flows.Recipient | null> {
    return flows.recipient(this.app(this.you), this.id, onProgress);
  }

  /** Moves the table's clock to exchange day; the guests then guess. */
  async skipToExchange(): Promise<void> {
    const r = this.table.round(this.id);
    this.table.time = Math.max(this.table.time, r.exchangeAt);
    this.changed();
    // Each guest knows only who they give to, so they guess among the rest.
    for (const g of this.guests) {
      const mine = await flows.recipient(this.app(g.addr), this.id);
      const choices = r.members.filter((m) => m.addr !== g.addr && m.addr !== mine?.addr);
      const pick = choices[Math.floor(this.random() * choices.length)];
      if (pick) await flows.guess(this.app(g.addr), this.id, pick.addr);
    }
    this.changed();
  }

  async guess(santa: string): Promise<void> {
    await flows.guess(this.app(this.you), this.id, santa);
    this.changed();
  }

  async keep(): Promise<void> {
    await flows.keep(this.app(this.you), this.id);
    this.changed();
  }

  /** Moves the table's clock to reveal night. */
  skipToReveal(): void {
    const r = this.table.round(this.id);
    this.table.time = Math.max(this.table.time, r.revealAt);
    this.changed();
  }

  /** Shows which card is yours, with the reveal proof the realm would check. */
  async reveal(): Promise<void> {
    await flows.reveal(this.app(this.you), this.id);
    this.changed();
  }

  /** The guests reveal, one after another, so the ring fills in. */
  async guestsReveal(onGuest?: (g: PracticeGuest) => void | Promise<void>): Promise<void> {
    for (const g of this.guests) {
      if ((this.table.round(this.id).members.find((m) => m.addr === g.addr)?.card ?? -1) >= 0) continue;
      await onGuest?.(g);
      await flows.reveal(this.app(g.addr), this.id);
      this.changed();
    }
  }

  /** Your practice ornament's Input, with its live charms; null until it is made. */
  ornament(): Input | null {
    return this.table.keepsakeInput(this.id, this.you);
  }
}
