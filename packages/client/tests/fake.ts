// A fake chain for the flow tests: the realm's happy path for the calls the
// tests use, with every Join checked by the shared checker and every Open by
// checkOpen, so a flow that builds a bad proof fails here as it would onchain.
// It mirrors only what the tests need; the realm's own tests cover the realm.
import {
  type ChangeView,
  type MemberView,
  type RoundView,
  type Rpc,
  TEST1,
  checkChange,
  checkOpen,
  emptyHatBytes,
  fromHex,
  hatHashBytes,
  realmPath,
  roundRef,
} from "@blind-hat/chain";
import { decodeHat, decodeJoinProof, encodePoint, fromBase64, toBase64 } from "@blind-hat/crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { type Config, Problem, Reads, type Signer, makeConfig, memoryVault } from "../src/index.ts";
import type { Vault } from "../src/vault.ts";

export const CFG: Config = makeConfig({ network: "local", realm: realmPath(TEST1) });

const hex = (b: Uint8Array) => bytesToHex(b);

export interface Sent {
  who: string;
  func: string;
  args: string[];
  send: string;
}

export class FakeChain {
  time = 1_000_000;
  height = 1;
  nextId = 0;
  readonly rounds = new Map<number, RoundView>();
  readonly hats = new Map<number, Uint8Array>();
  readonly pieces = new Map<string, Uint8Array>();
  readonly balances = new Map<string, bigint>();
  readonly sent: Sent[] = [];
  /** Runs before a call is applied, for tests that change the chain in between. */
  before: ((s: Sent) => void) | null = null;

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
    const chain = this;
    return new (class extends Reads {
      override async round(id: number) {
        return structuredClone(chain.round(id));
      }
      override async latest() {
        return { height: chain.height, time: chain.time };
      }
      override async designs() {
        return { occasions: [{ key: "secret-santa", label: "Secret Santa", default: "secret-santa-2026" }], designs: [], awards: [] };
      }
      override async balance(addr: string) {
        return chain.balances.get(addr) ?? 0n;
      }
      override async checks() {
        return null;
      }
      override async openPieces(r: RoundView) {
        const members = r.members.filter((m) => m.out === "" && m.opened);
        return { members, pieces: members.map((m) => chain.pieces.get(`${r.id}:${m.addr}`)!) };
      }
    })(CFG, {} as Rpc, null, vault);
  }

  private refuse(msg: string): never {
    throw new Problem("refused", msg);
  }

  private apply(s: Sent): { events: { type: string; attrs: Record<string, string> }[]; data: string } {
    const none = { events: [], data: "" };
    switch (s.func) {
      case "Create": {
        const id = ++this.nextId;
        const [occasion, design, theme, title, rules, registerBy, drawBy, exchangeAt, revealAt, starter] = s.args;
        const hat = emptyHatBytes();
        const ref = roundRef(CFG.chainId, CFG.realm, id);
        this.hats.set(id, hat);
        this.rounds.set(id, {
          id,
          host: s.who,
          occasion: occasion!,
          design: design || "secret-santa-2026",
          theme: theme!,
          designPath: CFG.realm,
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
          phase: "inviting",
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
        const [, name, wish, saltHash, hatB64, proofB64] = s.args;
        const ref = roundRef(CFG.chainId, CFG.realm, id);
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
        if (finding) this.refuse(`The fake chain's checker found: ${finding.why}`);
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
        r.startedAt = this.time;
        r.phase = "drawing";
        return none;
      }
      case "Open": {
        const id = Number(s.args[0]);
        const r = this.round(id);
        const m = r.members.find((x) => x.addr === s.who && x.out === "");
        if (!m) this.refuse("You are not a member of this round.");
        if (hex(sha256(fromBase64(s.args[1]!))) !== m!.saltHash) this.refuse("The salt does not match the one you committed to.");
        const pieces = fromBase64(s.args[2]!);
        const ref = roundRef(CFG.chainId, CFG.realm, id);
        const f = checkOpen(ref, r, this.hats.get(id)!, s.who, fromHex(m!.y), pieces);
        if (f) this.refuse(`The fake chain's checker found: ${f.why}`);
        this.pieces.set(`${id}:${s.who}`, pieces);
        m!.opened = true;
        m!.pieces = hex(sha256(pieces));
        if (r.members.every((x) => x.out !== "" || x.opened)) r.roundSeed = "ab".repeat(32);
        return none;
      }
      case "Guess":
      case "Keep":
      case "SetProfile":
        return none;
      default:
        this.refuse(`The fake chain does not know ${s.func}.`);
    }
  }
}
