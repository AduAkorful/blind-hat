// The heavy crypto, as jobs that take and return plain bytes and strings, so a
// Web Worker (or a Node worker thread) can run them and the page stays
// responsive. inlineJobs runs them on the calling thread; the app wraps the
// same object in a worker.
import {
  type Context,
  MIX_ROUNDS,
  type RoundRef,
  decodeHat,
  decodePieces,
  encodeHat,
  encodeJoinProof,
  encodeLeaveProof,
  encodeMixCall,
  encodePieces,
  encodeReveal,
  findOwnCard,
  join,
  leave,
  mixAgain,
  openPieces,
  proveReveal,
  readRecipient,
} from "@blind-hat/crypto";
import { type RoundSecret, secretsOf } from "./secrets.ts";

/** A proof context as plain data: the round id is a number. */
export interface JobContext {
  chainId: string;
  realm: string;
  round: number;
  caller: string;
  step: number;
  redraws: number;
}

export interface JobRef {
  chainId: string;
  realm: string;
  round: number;
}

export interface Progress {
  /** A short line for the waiting-time show, such as "Mixing the hat". */
  step: string;
  /** While the mix is proved: how many of `total` trial mixes are done. */
  done?: number;
  total?: number;
}

export type OnProgress = (p: Progress) => void;

export interface Change {
  hat: Uint8Array;
  proof: Uint8Array;
}

export interface CryptoJobs {
  /** Your card into the hat: lock every card, add yours, mix, prove. */
  join(ctx: JobContext, hat: Uint8Array, secret: RoundSecret, onProgress?: OnProgress): Promise<Change>;
  /** Mix the hat again after a wind-back or redraw. */
  mix(ctx: JobContext, hat: Uint8Array, onProgress?: OnProgress): Promise<Change>;
  /** Take your card out: unlock every card. */
  leave(ctx: JobContext, hat: Uint8Array, secret: RoundSecret, onProgress?: OnProgress): Promise<Change>;
  /** Your open pieces, one per card. */
  open(ctx: JobContext, hat: Uint8Array, secret: RoundSecret, onProgress?: OnProgress): Promise<Uint8Array>;
  /** The reveal proof for reveal night, and the card it shows. */
  reveal(ctx: JobContext, hat: Uint8Array, secret: RoundSecret): Promise<{ proof: Uint8Array; card: number }>;
  /** Whose name is on the card after yours, from every member's pieces (in member order). */
  recipient(ref: JobRef, hat: Uint8Array, secret: RoundSecret, pieces: Uint8Array[], addresses: string[]): Promise<string | null>;
  /** Your card's place in the hat, or -1. */
  ownCard(hat: Uint8Array, secret: RoundSecret): Promise<number>;
}

const ctxOf = (c: JobContext): Context => ({ ...c, round: BigInt(c.round) });
const refOf = (r: JobRef): RoundRef => ({ chainId: r.chainId, realm: r.realm, round: BigInt(r.round) });

const rounds = (onProgress: OnProgress | undefined, step: string) => (onProgress ? (done: number) => onProgress({ step, done, total: MIX_ROUNDS }) : undefined);

export const inlineJobs: CryptoJobs = {
  async join(ctx, hat, secret, onProgress) {
    onProgress?.({ step: "Locking every card and adding yours", done: 0, total: MIX_ROUNDS });
    const r = join(ctxOf(ctx), decodeHat(hat), ctx.caller, secretsOf(secret), undefined, rounds(onProgress, "Mixing the hat and proving it"));
    return { hat: encodeHat(r.hat), proof: encodeJoinProof(r.proof) };
  },
  async mix(ctx, hat, onProgress) {
    onProgress?.({ step: "Mixing the hat and proving it", done: 0, total: MIX_ROUNDS });
    const before = decodeHat(hat);
    const r = mixAgain(ctxOf(ctx), before, undefined, rounds(onProgress, "Mixing the hat and proving it"));
    return { hat: encodeHat(r.hat), proof: encodeMixCall(r.proof, r.hat.cards.length) };
  },
  async leave(ctx, hat, secret, onProgress) {
    onProgress?.({ step: "Unlocking every card and taking yours out" });
    const r = leave(ctxOf(ctx), decodeHat(hat), secretsOf(secret));
    return { hat: encodeHat(r.hat), proof: encodeLeaveProof(r.proof) };
  },
  async open(ctx, hat, secret, onProgress) {
    onProgress?.({ step: "Making your open pieces" });
    return encodePieces(openPieces(ctxOf(ctx), decodeHat(hat), secretsOf(secret)));
  },
  async reveal(ctx, hat, secret) {
    const p = proveReveal(ctxOf(ctx), decodeHat(hat), secretsOf(secret));
    return { proof: encodeReveal(p), card: p.index };
  },
  async recipient(ref, hat, secret, pieces, addresses) {
    return readRecipient(refOf(ref), decodeHat(hat), secretsOf(secret), pieces.map(decodePieces), addresses);
  },
  async ownCard(hat, secret) {
    return findOwnCard(decodeHat(hat), secretsOf(secret).x);
  },
};

/** The names of the jobs, for a worker's message protocol. */
export const JOB_NAMES = ["join", "mix", "leave", "open", "reveal", "recipient", "ownCard"] as const;
export type JobName = (typeof JOB_NAMES)[number];
