import { beforeAll, describe, expect, it } from "vitest";
import {
  G,
  type Hat,
  type JoinProof,
  type Piece,
  type Secrets,
  applyLeave,
  checkJoin,
  checkLeave,
  decodeHat,
  decodeJoinProof,
  decodeLeaveProof,
  decodeMixCall,
  decodePieces,
  decodeReveal,
  emptyHat,
  encodeHat,
  encodeJoinProof,
  encodeLeaveProof,
  encodeMixCall,
  encodePieces,
  encodeReveal,
  findBadMixRound,
  findBadPiece,
  join,
  joinMixInput,
  leave,
  mixAgain,
  openPieces,
  proveReveal,
  publicKeys,
  readRecipient,
  verifyMix,
  verifyMixRound,
  verifyPiece,
  verifyReveal,
} from "../src/index.ts";
import { REF, addresses, ctxFor, secretsFor, seededRng } from "./helpers.ts";

const rng = seededRng("draw");
const members = addresses(3);
let secrets: Secrets[];
const hats: Hat[] = [emptyHat()];
const proofs: JoinProof[] = [];
let final: Hat;
let pieces: Piece[][];
const openCtx = (i: number) => ctxFor(members[i]!, members.length);

beforeAll(() => {
  secrets = secretsFor(members.length, rng);
  members.forEach((address, i) => {
    const { hat, proof } = join(ctxFor(address, i), hats[i]!, address, secrets[i]!, rng);
    hats.push(hat);
    proofs.push(proof);
  });
  final = hats.at(-1)!;
  pieces = secrets.map((s, i) => openPieces(openCtx(i), final, s, rng));
});

describe("registering", () => {
  it("passes every check after a trip through the wire format", () => {
    members.forEach((address, i) => {
      const proof = decodeJoinProof(encodeJoinProof(proofs[i]!));
      const after = decodeHat(encodeHat(hats[i + 1]!));
      expect(checkJoin(ctxFor(address, i), hats[i]!, address, proof, after)).toBeNull();
    });
  });

  it("rejects a proof replayed under another caller, step, round or chain", () => {
    const [before, after, proof] = [hats[2]!, hats[3]!, proofs[2]!];
    const ctx = ctxFor(members[2]!, 2);
    expect(checkJoin({ ...ctx, caller: members[0]! }, before, members[0]!, proof, after)).toEqual({ part: "key" });
    expect(checkJoin({ ...ctx, step: 3 }, before, members[2]!, proof, after)).toEqual({ part: "key" });
    expect(checkJoin({ ...ctx, redraws: 1 }, before, members[2]!, proof, after)).toEqual({ part: "key" });
    expect(checkJoin({ ...ctx, round: ctx.round + 1n }, before, members[2]!, proof, after)).toEqual({ part: "key" });
    expect(checkJoin({ ...ctx, chainId: "onyx-1" }, before, members[2]!, proof, after)).toEqual({ part: "key" });
  });

  it("rejects a tag that is not x·B and a key that is not the prover's", () => {
    const [before, after, proof] = [hats[2]!, hats[3]!, proofs[2]!];
    const ctx = ctxFor(members[2]!, 2);
    expect(checkJoin(ctx, before, members[2]!, { ...proof, tag: proof.tag.add(G) }, after)).toEqual({ part: "key" });
    expect(checkJoin(ctx, before, members[2]!, { ...proof, keys: publicKeys(secrets[0]!) }, after)).toEqual({ part: "key" });
  });

  it("rejects a lock that changes a card by more than y·c1", () => {
    const [before, after, proof] = [hats[2]!, hats[3]!, proofs[2]!];
    const locks = proof.locks.map((l, k) => (k === 1 ? { ...l, c2: l.c2.add(G) } : l));
    expect(checkJoin(ctxFor(members[2]!, 2), before, members[2]!, { ...proof, locks }, after)).toEqual({ part: "lock", index: 1 });
  });

  it("rejects the wrong number of locks", () => {
    const [before, after, proof] = [hats[2]!, hats[3]!, proofs[2]!];
    expect(checkJoin(ctxFor(members[2]!, 2), before, members[2]!, { ...proof, locks: proof.locks.slice(1) }, after)).toEqual({ part: "shape" });
  });

  it("rejects a mixed hat with a changed card, and a flag finds the failing round", () => {
    const [before, after, proof] = [hats[2]!, hats[3]!, proofs[2]!];
    const ctx = ctxFor(members[2]!, 2);
    const forged = { ...after, cards: after.cards.map((c, k) => (k === 0 ? { ...c, c2: c.c2.add(G) } : c)) };
    const fault = checkJoin(ctx, before, members[2]!, proof, forged);
    expect(fault?.part).toBe("mix");
    const input = joinMixInput(ctx, before, members[2]!, proof);
    const round = fault?.part === "mix" ? fault.round : -1;
    expect(verifyMixRound(ctx, input, forged, proof.mix.commits, round, proof.mix.openings[round]!)).toBe(false);
    for (const r of [0, 1, 79]) expect(verifyMixRound(ctx, input, after, proof.mix.commits, r, proof.mix.openings[r]!)).toBe(true);
  });

  it("rejects a mix that swaps the joiner's card for someone else's name", () => {
    const ctx = ctxFor(members[2]!, 2);
    const other = join(ctx, hats[2]!, "g1outsider", secrets[2]!, rng);
    expect(checkJoin(ctx, hats[2]!, members[2]!, proofs[2]!, other.hat)?.part).toBe("mix");
    expect(checkJoin(ctx, hats[2]!, members[2]!, other.proof, other.hat)?.part).toBe("mix");
  });

  it("rejects a mix proof with a round missing", () => {
    const ctx = ctxFor(members[1]!, 1);
    const proof = proofs[1]!;
    const input = joinMixInput(ctx, hats[1]!, members[1]!, proof);
    const short = { commits: proof.mix.commits.slice(1), openings: proof.mix.openings.slice(1) };
    expect(findBadMixRound(ctx, input, hats[2]!, short)).toBe(0);
  });
});

describe("opening and reading", () => {
  it("gives every member someone else, in one circle", () => {
    const to = secrets.map((s) => members.indexOf(readRecipient(REF, final, s, pieces, members)!));
    expect(to.every((r, j) => r >= 0 && r !== j)).toBe(true);
    expect(new Set(to).size).toBe(members.length);
  });

  it("checks every member's pieces after a trip through the wire format", () => {
    secrets.forEach((s, i) => {
      expect(findBadPiece(openCtx(i), final, publicKeys(s).Y, decodePieces(encodePieces(pieces[i]!)))).toBe(-1);
    });
  });

  it("rejects a forged piece, a piece under another key, and a missing piece", () => {
    const Y = publicKeys(secrets[0]!).Y;
    const p = pieces[0]![1]!;
    expect(verifyPiece(openCtx(0), final, Y, 1, { ...p, E: p.E.add(G) })).toBe(false);
    expect(verifyPiece(openCtx(0), final, Y, 1, { ...p, D: p.D.add(G) })).toBe(false);
    expect(verifyPiece(openCtx(0), final, publicKeys(secrets[1]!).Y, 1, p)).toBe(false);
    expect(verifyPiece(openCtx(0), final, Y, 2, p)).toBe(false);
    expect(findBadPiece(openCtx(0), final, Y, pieces[0]!.slice(1))).toBe(0);
  });
});

describe("revealing", () => {
  it("proves the member's own card, and nobody else's", () => {
    const ctx = openCtx(1);
    const reveal = decodeReveal(encodeReveal(proveReveal(ctx, final, secrets[1]!, rng)));
    const X = publicKeys(secrets[1]!).X;
    expect(verifyReveal(ctx, final, X, reveal)).toBe(true);
    expect(verifyReveal(ctx, final, publicKeys(secrets[0]!).X, reveal)).toBe(false);
    expect(verifyReveal(ctx, final, X, { ...reveal, index: (reveal.index + 1) % 3 })).toBe(false);
    expect(verifyReveal(openCtx(0), final, X, reveal)).toBe(false);
  });
});

describe("leaving and redrawing", () => {
  it("lets a member leave; the rest still read each other", () => {
    const ctx = ctxFor(members[1]!, 3);
    const keys = publicKeys(secrets[1]!);
    const { hat, proof } = leave(ctx, final, secrets[1]!, rng);
    const decoded = decodeLeaveProof(encodeLeaveProof(proof));
    expect(checkLeave(ctx, final, keys, decoded)).toBeNull();
    expect(encodeHat(applyLeave(final, keys.Y, decoded))).toEqual(encodeHat(hat));
    const stay = [0, 2];
    const left = stay.map((i) => openPieces(ctxFor(members[i]!, 4), hat, secrets[i]!, rng));
    const to = stay.map((i) => readRecipient(REF, hat, secrets[i]!, left, members));
    expect(to).toEqual([members[2], members[0]]);
  });

  it("rejects a forged unlock and an unlock under another key", () => {
    const ctx = ctxFor(members[1]!, 3);
    const keys = publicKeys(secrets[1]!);
    const { proof } = leave(ctx, final, secrets[1]!, rng);
    const unlocks = proof.unlocks.map((u, k) => (k === 2 ? { ...u, U: u.U.add(G) } : u));
    expect(checkLeave(ctx, final, keys, { ...proof, unlocks })).toEqual({ part: "unlock", index: 2 });
    expect(checkLeave(ctx, final, { ...keys, Y: publicKeys(secrets[0]!).Y }, proof)).toEqual({ part: "unlock", index: 0 });
    expect(checkLeave(ctx, final, { ...keys, X: publicKeys(secrets[0]!).X }, proof)).toEqual({ part: "own" });
  });

  it("mixes again after a redraw, and everyone still reads", () => {
    const ctx = ctxFor(members[0]!, 3, 1);
    const { hat, proof } = mixAgain(ctx, final, rng);
    expect(verifyMix(ctx, final, hat, proof)).toBe(true);
    expect(verifyMix({ ...ctx, redraws: 0 }, final, hat, proof)).toBe(false);
    const call = encodeMixCall(proof, hat.cards.length);
    expect(verifyMix(ctx, final, hat, decodeMixCall(call, hat.cards.length))).toBe(true);
    expect(() => decodeMixCall(call, hat.cards.length + 1)).toThrow(/size/);
    expect(() => decodeMixCall(call.subarray(1), hat.cards.length)).toThrow(/version/);
    const again = secrets.map((s, i) => openPieces(ctxFor(members[i]!, 4, 1), hat, s, rng));
    const to = secrets.map((s) => members.indexOf(readRecipient(REF, hat, s, again, members)!));
    expect(to.every((r, j) => r >= 0 && r !== j)).toBe(true);
  });
});
