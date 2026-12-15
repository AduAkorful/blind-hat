// Looks for a hat or its invitations the wallet has already sent, so the same
// thing is never paid for twice. The page may have lost track of it: a closed
// tab, a cut-off wait, or a network that stopped before taking it in. Nothing
// here depends on the checking service, which can be a few blocks behind.
import { type MsgCall, type RoundView, type Rpc, decodeTx, isCall, recentRounds, txHash } from "@blind-hat/chain";
import { toBase64 } from "@blind-hat/crypto";
import { type NewRound, createArgs, createCoins } from "./flows.ts";
import type { Reads } from "./reads.ts";

export type Earlier =
  /** Sent, and waiting in the network's queue. */
  | { state: "queued"; hash: string }
  /** In a block: the round, and whether anyone has been invited to it. */
  | { state: "made"; id: number; invited: boolean };

/** Public addresses can share out calls between nodes, each with its own queue, so more than one look is taken. */
const QUEUE_LOOKS = 2;

/** The hash of a queued call to pkg that matches, or null. */
async function queued(rpc: Pick<Rpc, "queue">, pkg: string, match: (m: MsgCall) => boolean): Promise<string | null> {
  const looks = await Promise.all(Array.from({ length: QUEUE_LOOKS }, () => rpc.queue()));
  for (const bytes of looks.flat()) {
    try {
      if (decodeTx(bytes).msgs.some((m) => isCall(m) && m.pkgPath === pkg && match(m))) return toBase64(txHash(bytes));
    } catch {
      // not a transaction this codec reads; it cannot be one of ours
    }
  }
  return null;
}

const isInvited = (r: RoundView): boolean => r.invited.length > 0 || r.links.length > 0 || r.members.length > 0;

/** The same hat: everything the host chose that a round shows. */
const isSame = (r: RoundView, host: string, n: NewRound): boolean =>
  r.host === host &&
  !r.cancelled &&
  r.occasion === n.occasion &&
  (!n.design || r.design === n.design) &&
  r.theme === (n.theme ?? "") &&
  r.title === n.title &&
  r.rules === (n.rules ?? "") &&
  r.registerBy === n.registerBy &&
  r.drawBy === n.drawBy &&
  r.exchangeAt === n.exchangeAt &&
  r.revealAt === n.revealAt &&
  BigInt(r.starter) === n.starter;

/** Letters and digits only: the realm's page escapes the rest of a title. */
const plain = (s: string): string => s.replace(/[^\p{L}\p{N}]/gu, "");

/** This exact hat, already sent by the host; null when it was not. Throws when the chain cannot be asked. */
export async function earlierHat(reads: Reads, host: string, n: NewRound): Promise<Earlier | null> {
  const { rpc, cfg } = reads;
  const args = createArgs(n);
  const coins = createCoins(n);
  // The queue first: a hat that lands between the two looks is then seen by the second.
  const hash = await queued(rpc, cfg.realm, (m) => m.func === "Create" && m.caller === host && m.send === coins && m.args.length === args.length && m.args.every((a, i) => a === args[i]));
  if (hash) return { state: "queued", hash };
  const title = plain(n.title);
  for (const { id } of (await recentRounds(rpc, cfg.realm)).filter((r) => plain(r.title) === title)) {
    const r = await reads.round(id);
    if (isSame(r, host, n)) return { state: "made", id, invited: isInvited(r) };
  }
  return null;
}

/** The invitations to a round just made, already sent by the host; null when they were not. */
export async function earlierInvitations(reads: Reads, host: string, id: number): Promise<Earlier | null> {
  const hash = await queued(reads.rpc, reads.cfg.realm, (m) => m.func === "Invite" && m.caller === host && m.args[0] === String(id));
  if (hash) return { state: "queued", hash };
  return isInvited(await reads.round(id)) ? { state: "made", id, invited: true } : null;
}
