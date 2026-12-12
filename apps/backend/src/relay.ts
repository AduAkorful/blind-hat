// Relaying link requests for joiners with no GNOT yet. The link signature, not
// the sender, decides whether a request counts, so the service only pays the
// gas, and the realm pays it back from the round's gas pot. Everything the
// realm would refuse is refused here first, so no gas is spent on it.
import { type RoundView, type Rpc, type Sender, isAddress, readRound, realmCall, requestArgs, roundRef, sendCall, senderAddress } from "@blind-hat/chain";
import { fromBase64, verifyRequest } from "@blind-hat/crypto";
import type { Store } from "./store.ts";

const LINK_KEY_BYTES = 32;
const LINK_SIG_BYTES = 64;
const MAX_NAME = 40;
const HOUR = 3600;
const DAY = 24 * HOUR;

export interface RelayRequest {
  round: number;
  who: string;
  name: string;
  /** base64 */
  linkKey: string;
  /** base64 */
  sig: string;
}

export type RelayResult = { ok: true; tx: string } | { ok: false; status: number; error: string };

const refuse = (status: number, error: string): RelayResult => ({ ok: false, status, error });

/** Reads and checks the body's shape. */
export function parseRelay(body: unknown): RelayRequest | string {
  if (typeof body !== "object" || body === null) return "send a JSON object";
  const b = body as Record<string, unknown>;
  if (typeof b.round !== "number" || !Number.isSafeInteger(b.round) || b.round < 1) return "round must be a round id";
  for (const k of ["who", "name", "linkKey", "sig"]) if (typeof b[k] !== "string") return `${k} must be a string`;
  return { round: b.round, who: b.who as string, name: b.name as string, linkKey: b.linkKey as string, sig: b.sig as string };
}

const b64 = (s: string): Uint8Array | null => {
  try {
    return fromBase64(s);
  } catch {
    return null;
  }
};

/** Why the realm would refuse this request, or null. Checks only public data and the signature. */
export function relayProblem(round: RoundView, req: RelayRequest, ref: Parameters<typeof verifyRequest>[1], now: number): string | null {
  if (!isAddress(req.who)) return "not a wallet address";
  const nameBytes = new TextEncoder().encode(req.name).length;
  if (nameBytes === 0 || nameBytes > MAX_NAME) return `the name must be 1 to ${MAX_NAME} bytes`;
  const key = b64(req.linkKey);
  const sig = b64(req.sig);
  if (!key || key.length !== LINK_KEY_BYTES || !sig || sig.length !== LINK_SIG_BYTES) return "the link key or signature has the wrong length";
  if (round.cancelled || round.startedAt !== 0 || now > round.registerBy) return "registration has closed";
  const link = round.links.find((l) => l.key === Buffer.from(key).toString("hex"));
  if (!link) return "this link is not part of the round";
  if (link.state !== "open") return "this link has been used";
  if (round.members.some((m) => m.addr === req.who && m.out !== "")) return "that wallet is out of this round";
  if (round.invited.some((i) => i.addr === req.who) || round.requests.some((q) => q.addr === req.who)) return "that wallet is already invited or has asked";
  if (!verifyRequest(key, ref, req.who, req.name, sig)) return "the link signature does not hold";
  if (round.gasPot < round.relayFee) return "the round's gas pot cannot pay for relaying; send the request from your own wallet";
  return null;
}

/** Checks a request, then sends it from the service's wallet. */
export async function relay(
  o: { rpc: Rpc; store: Store; sender: Sender | null; chainId: string; realm: string; perIpHour: number; perRoundDay: number },
  req: RelayRequest,
  ip: string,
): Promise<RelayResult> {
  if (!o.sender) return refuse(503, "this service does not relay");
  const now = Math.floor(Date.now() / 1000);
  if ((await o.store.relaysSince(now - HOUR, { ip })) >= o.perIpHour) return refuse(429, "too many requests from this address; try later");
  if ((await o.store.relaysSince(now - DAY, { round: req.round })) >= o.perRoundDay) return refuse(429, "too many requests for this round today");
  let round: RoundView;
  try {
    round = await readRound(o.rpc, o.realm, req.round);
  } catch {
    return refuse(404, "no such round");
  }
  const problem = relayProblem(round, req, roundRef(o.chainId, o.realm, req.round), now);
  const record = (status: "sent" | "refused" | "failed", tx: string | null, error: string | null): Promise<void> =>
    o.store.addRelay({ round: req.round, who: req.who, ip, at: now, status, tx, error });
  if (problem) {
    await record("refused", null, problem);
    return refuse(400, problem);
  }
  const args = requestArgs(req.round, req.who, req.name, fromBase64(req.linkKey), fromBase64(req.sig));
  try {
    const sent = await sendCall(o.sender, realmCall(senderAddress(o.sender), o.realm, "Request", args));
    if (sent.error) throw new Error(sent.error);
    await record("sent", sent.hash, null);
    return { ok: true, tx: sent.hash };
  } catch (e) {
    await record("failed", null, (e as Error).message);
    return refuse(502, `the request was not sent: ${(e as Error).message}`);
  }
}
