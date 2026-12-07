// Writes realms/blindhat/fixtures_test.gno: two rounds built call by call with
// the real crypto, which the realm tests replay. Every proof is bound to the
// step and redraw count the realm will be at when the call lands, so the
// sequence below must follow the realm's rules exactly.
// Run: npm run fixtures -w @blind-hat/chain
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  type Context,
  type Hat,
  type MixProof,
  type Rng,
  type RoundRef,
  GROUP_ORDER,
  decodeHat,
  emptyHat,
  encodeHat,
  encodeJoinProof,
  encodeLeaveProof,
  encodeMixCall,
  encodePieces,
  encodeReveal,
  findBadMixRound,
  join,
  joinMixInput,
  leave,
  mixAgain,
  newLinkKey,
  newSecrets,
  openPieces,
  proveReveal,
  publicKeys,
  signRequest,
  verifyLock,
  verifyPiece,
  verifyUnlock,
} from "@blind-hat/crypto";
import { testAddress } from "../src/index.ts";

const CHAIN_ID = "dev"; // what gno test reports
const REALM = "gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/blindhat/v1";

function seededRng(seed: string): Rng {
  let counter = 0;
  let pool = new Uint8Array(0);
  return (length: number) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      if (pool.length === 0) pool = sha256(new TextEncoder().encode(`${seed}/${counter++}`));
      out[i] = pool[0]!;
      pool = pool.subarray(1);
    }
    return out;
  };
}

const rng = seededRng("blindhat-fixtures");
const bump = (z: bigint): bigint => (z + 1n) % GROUP_ORDER;
const check = (ok: boolean, what: string): void => {
  if (!ok) throw new Error(`fixture check failed: ${what}`);
};

/** Breaks one mix round's opening without changing its length. */
function breakRound(mix: MixProof, r: number): void {
  const o = mix.openings[r]!;
  if ("seed" in o) o.seed[0]! ^= 1;
  else o.delta[0] = bump(o.delta[0]!);
}

interface Change {
  who: string;
  step: number;
  hat: Hat;
  hatBytes: Uint8Array;
  proof: Uint8Array;
  salt?: Uint8Array;
}
interface Open {
  who: string;
  salt: Uint8Array;
  pieces: Uint8Array;
}

class Round {
  readonly ref: RoundRef;
  readonly secrets = new Map<string, ReturnType<typeof newSecrets>>();
  hat: Hat = emptyHat();
  step = 0;
  redraws = 0;

  constructor(id: bigint) {
    this.ref = { chainId: CHAIN_ID, realm: REALM, round: id };
  }
  ctx(who: string): Context {
    return { ...this.ref, caller: testAddress(who), step: this.step, redraws: this.redraws };
  }
  keys(who: string) {
    let s = this.secrets.get(who);
    if (!s) this.secrets.set(who, (s = newSecrets(rng)));
    return s;
  }
  /** Records a change the way the realm does: the step moves on by one. */
  private done(who: string, hat: Hat, proof: Uint8Array, salt?: Uint8Array, hatBytes = encodeHat(hat)): Change {
    const c: Change = { who, step: this.step, hat, hatBytes, proof, ...(salt ? { salt } : {}) };
    this.hat = hat;
    this.step++;
    return c;
  }
  join(who: string, tamper?: (p: ReturnType<typeof join>["proof"], ctx: Context, before: Hat, after: Hat) => void, hatBytes?: (h: Hat) => Uint8Array): Change {
    const ctx = this.ctx(who);
    const before = this.hat;
    const { hat, proof } = join(ctx, before, testAddress(who), this.keys(who), rng);
    tamper?.(proof, ctx, before, hat);
    return this.done(who, hat, encodeJoinProof(proof), rng(32), hatBytes?.(hat));
  }
  leave(who: string, tamper?: (p: ReturnType<typeof leave>["proof"], ctx: Context, before: Hat) => void): Change {
    const ctx = this.ctx(who);
    const before = this.hat;
    const { hat, proof } = leave(ctx, before, this.keys(who), rng);
    tamper?.(proof, ctx, before);
    return this.done(who, hat, encodeLeaveProof(proof));
  }
  mix(who: string, tamper?: (p: MixProof, ctx: Context, before: Hat, after: Hat) => void): Change {
    const ctx = this.ctx(who);
    const before = this.hat;
    const { hat, proof } = mixAgain(ctx, before, rng);
    tamper?.(proof, ctx, before, hat);
    return this.done(who, hat, encodeMixCall(proof, hat.cards.length), rng(32));
  }
  open(who: string, salt: Uint8Array, badPiece = -1): Open {
    const ctx = this.ctx(who);
    const s = this.keys(who);
    const pieces = openPieces(ctx, this.hat, s, rng);
    if (badPiece >= 0) {
      pieces[badPiece]!.proof.z[0] = bump(pieces[badPiece]!.proof.z[0]!);
      check(!verifyPiece(ctx, this.hat, publicKeys(s).Y, badPiece, pieces[badPiece]!), "bad piece fails");
    }
    return { who, salt, pieces: encodePieces(pieces) };
  }
  /** A wind-back or upheld flag: the hat goes back and the step moves on. */
  rewindTo(hat: Hat, redraw = false): void {
    this.hat = hat;
    this.step++;
    if (redraw) this.redraws++;
  }
}

// The main round: six join (frank through a link), frank leaves, five start,
// erin misses the draw, the host redraws, the four left mix again, start, open,
// guess and reveal.
const main = new Round(1n);
const mainNames = ["alice", "bob", "carol", "dave", "erin", "frank"];
const mainJoins = mainNames.map((n) => main.join(n));
const mainLeave = main.leave("frank");
const firstOpens = mainNames.slice(0, 4).map((n, i) => main.open(n, mainJoins[i]!.salt!));
main.rewindTo(mainJoins[3]!.hat, true); // Redraw: erin is out; back to after dave's join
const mainMixes = mainNames.slice(0, 4).map((n) => main.mix(n));
const opens = mainNames.slice(0, 4).map((n, i) => main.open(n, mainMixes[i]!.salt!));
const reveals = mainNames.slice(0, 4).map((n) => {
  const p = proveReveal(main.ctx(n), main.hat, main.keys(n), rng);
  return { who: n, proof: encodeReveal(p), card: p.index };
});
const cardOf = new Map(reveals.map((r) => [r.who, r.card]));
const ownerOf = (k: number): string => reveals.find((r) => r.card === (k + 4) % 4)!.who;
const santaOf = (n: string): string => ownerOf(cardOf.get(n)! - 1);
const recipientOf = (n: string): string => ownerOf(cardOf.get(n)! + 1);
// alice and carol guess right; bob guesses wrong; dave does not guess.
const guesses = new Map<string, string>([
  ["alice", santaOf("alice")],
  ["bob", mainNames.slice(0, 4).find((n) => n !== "bob" && n !== santaOf("bob"))!],
  ["carol", santaOf("carol")],
]);
const charms = mainNames.slice(0, 4).map((n) => {
  const out: string[] = [];
  if (guesses.get(n) === santaOf(n)) out.push("detective");
  const g = guesses.get(recipientOf(n));
  if (g !== undefined && g !== n) out.push("ghost");
  if (n === "alice") out.push("host");
  return { who: n, charms: out };
});
const roundSeed = sha256(new Uint8Array(opens.flatMap((o) => [...o.salt])));
const link = newLinkKey(rng(32));
const linkSig = signRequest(link.secretKey, main.ref, testAddress("frank"), "frank");

// The cheat round: one bad change for each flag kind. Each upheld flag winds
// the hat back, which the step and redraw counts follow.
const cheat = new Round(2n);
const anna = cheat.join("anna");
const badLockK = 0;
const badLock = cheat.join("dora", (p, ctx, before) => {
  p.locks[badLockK]!.proof.z[0] = bump(p.locks[badLockK]!.proof.z[0]!);
  check(!verifyLock(ctx, p.keys.Y, badLockK, before.cards[badLockK]!, p.locks[badLockK]!), "bad lock fails");
});
cheat.rewindTo(anna.hat);
const badMixRound = 5;
const badMix = cheat.join("ezra", (p, ctx, before, after) => {
  breakRound(p.mix, badMixRound);
  const input = joinMixInput(ctx, before, testAddress("ezra"), p);
  check(findBadMixRound(ctx, input, after, p.mix) === badMixRound, "bad join mix round fails first");
});
cheat.rewindTo(anna.hat);
const badCard = cheat.join("fay", undefined, (h) => {
  const b = encodeHat(h);
  b[1 + 64 + 64 + 4 + 64 + 63]! ^= 1; // card 0's c2 leaves the curve
  return b;
});
check(
  (() => {
    try {
      decodeHat(badCard.hatBytes);
      return false;
    } catch {
      return true;
    }
  })(),
  "bad card does not decode",
);
cheat.rewindTo(anna.hat);
const ben = cheat.join("ben");
const cleo = cheat.join("cleo");
const gus = cheat.join("gus");
let badUnlockK = -1;
const badLeave = cheat.leave("cleo", (p, ctx, before) => {
  badUnlockK = (p.index + 1) % before.cards.length;
  const u = p.unlocks[badUnlockK]!;
  u.proof.z[0] = bump(u.proof.z[0]!);
  check(!verifyUnlock(ctx, publicKeys(cheat.keys("cleo")).Y, badUnlockK, before.cards[badUnlockK]!, u), "bad unlock fails");
});
cheat.rewindTo(ben.hat); // Restore: back to after ben's join; gus joins again
const gusAgain = cheat.join("gus");
const hugo = cheat.join("hugo");
const badPieceK = 1;
const hugoOpen = cheat.open("hugo", hugo.salt!, badPieceK);
cheat.rewindTo(gusAgain.hat, true); // FlagOpen upheld after Start: a redraw
const annaMix = cheat.mix("anna");
const badBenMixRound = 9;
const badBenMix = cheat.mix("ben", (p, ctx, before, after) => {
  breakRound(p, badBenMixRound);
  check(findBadMixRound(ctx, before, after, p) === badBenMixRound, "bad mix round fails first");
});

// Gno source. Bytes are string literals with \x escapes, which the VM turns
// into []byte natively; decoding hex in Gno would cost far more gas.
const lit = (b: Uint8Array): string => {
  let s = '"';
  for (const c of b) {
    s += c >= 0x20 && c < 0x7f && c !== 0x22 && c !== 0x5c ? String.fromCharCode(c) : `\\x${c.toString(16).padStart(2, "0")}`;
  }
  return `${s}"`;
};
const str = (s: string): string => JSON.stringify(s);
const change = (c: Change): string =>
  `fxChange{Who: ${str(c.who)}, Step: ${c.step}, Hat: ${lit(c.hatBytes)}, Proof: ${lit(c.proof)}, Salt: ${lit(c.salt ?? new Uint8Array(0))}}`;
const open = (o: Open): string => `fxOpen{Who: ${str(o.who)}, Salt: ${lit(o.salt)}, Pieces: ${lit(o.pieces)}}`;
// gofmt aligns consecutive "Key: value" lines; a blank line between fields
// keeps the output as gofmt would leave it.
const fields = (pairs: [string, string][]): string => pairs.map(([k, v]) => `\t${k}: ${v},`).join("\n\n");
const list = <T>(xs: T[], f: (x: T) => string): string => `{\n${xs.map((x) => `\t\t${f(x)},\n`).join("")}\t}`;

const out = `// Code generated by packages/chain/scripts/fixtures.ts. DO NOT EDIT.

package blindhat

// fxChange is one change to the hat: who sent it, the step it was bound to,
// the new hat, the proof, and the salt whose hash went with it.
type fxChange struct {
	Who   string
	Step  uint32
	Hat   string
	Proof string
	Salt  string
}

type fxOpen struct {
	Who    string
	Salt   string
	Pieces string
}

type fxReveal struct {
	Who   string
	Proof string
	Card  int
}

type fxCharms struct {
	Who    string
	Charms []string
}

var fxMain = struct {
	ID         uint64
	Names      []string
	Joins      []fxChange
	Leave      fxChange
	FirstOpens []fxOpen
	Mixes      []fxChange
	Opens      []fxOpen
	Reveals    []fxReveal
	Guesses    map[string]string
	Charms     []fxCharms
	RoundSeed  string
	LinkKey    string
	LinkSig    string
}{
${fields([
  ["ID", `${main.ref.round}`],
  ["Names", `[]string{${mainNames.map(str).join(", ")}}`],
  ["Joins", `[]fxChange${list(mainJoins, change)}`],
  ["Leave", `${change(mainLeave)}`],
  ["FirstOpens", `[]fxOpen${list(firstOpens, open)}`],
  ["Mixes", `[]fxChange${list(mainMixes, change)}`],
  ["Opens", `[]fxOpen${list(opens, open)}`],
  ["Reveals", `[]fxReveal${list(reveals, (r) => `fxReveal{Who: ${str(r.who)}, Proof: ${lit(r.proof)}, Card: ${r.card}}`)}`],
  ["Guesses", `map[string]string{${[...guesses].map(([k, v]) => `${str(k)}: ${str(v)}`).join(", ")}}`],
  ["Charms", `[]fxCharms${list(charms, (c) => `fxCharms{Who: ${str(c.who)}, Charms: []string{${c.charms.map(str).join(", ")}}}`)}`],
  ["RoundSeed", `${lit(roundSeed)}`],
  ["LinkKey", `${lit(link.publicKey)}`],
  ["LinkSig", `${lit(linkSig)}`],
])}
}

var fxCheat = struct {
	ID             uint64
	Anna           fxChange
	BadLock        fxChange
	BadLockK       int
	BadMix         fxChange
	BadMixRound    int
	BadCard        fxChange
	Ben            fxChange
	Cleo           fxChange
	Gus            fxChange
	BadLeave       fxChange
	BadUnlockK     int
	GusAgain       fxChange
	Hugo           fxChange
	HugoOpen       fxOpen
	BadPieceK      int
	AnnaMix        fxChange
	BadBenMix      fxChange
	BadBenMixRound int
}{
${fields([
  ["ID", `${cheat.ref.round}`],
  ["Anna", `${change(anna)}`],
  ["BadLock", `${change(badLock)}`],
  ["BadLockK", `${badLockK}`],
  ["BadMix", `${change(badMix)}`],
  ["BadMixRound", `${badMixRound}`],
  ["BadCard", `${change(badCard)}`],
  ["Ben", `${change(ben)}`],
  ["Cleo", `${change(cleo)}`],
  ["Gus", `${change(gus)}`],
  ["BadLeave", `${change(badLeave)}`],
  ["BadUnlockK", `${badUnlockK}`],
  ["GusAgain", `${change(gusAgain)}`],
  ["Hugo", `${change(hugo)}`],
  ["HugoOpen", `${open(hugoOpen)}`],
  ["BadPieceK", `${badPieceK}`],
  ["AnnaMix", `${change(annaMix)}`],
  ["BadBenMix", `${change(badBenMix)}`],
  ["BadBenMixRound", `${badBenMixRound}`],
])}
}
`;

const target = fileURLToPath(new URL("../../../realms/blindhat/fixtures_test.gno", import.meta.url));
writeFileSync(target, out);
console.log(`wrote ${target} (${out.length} bytes)`);
