// The browser's session key: one per wallet for this realm, kept across rounds.
// Registered once with an Adena approval, it signs the large or timely calls
// (Join, Mix, Leave, Open, Guess, Reveal, Keep) with no popup. It may only call
// this realm, has no expiry until revoked, and may spend a daily allowance that
// covers fees and storage deposits.
import {
  type CreateSessionMsg,
  type RevokeSessionMsg,
  type Rpc,
  type SessionAccount,
  MSG_CREATE_SESSION,
  MSG_REVOKE_SESSION,
  addressOf,
  keyFromHex,
  keyToHex,
  newKey,
  publicKeyOf,
  sendMsg,
} from "@blind-hat/chain";
import { type AdenaClient, adenaSessionKey, contract, landed } from "./adena.ts";
import { Problem } from "./errors.ts";
import type { Vault } from "./vault.ts";

export interface SessionKey {
  secret: Uint8Array;
  /** 33-byte compressed public key. */
  pub: Uint8Array;
  address: string;
}

export function sessionKeyFrom(secret: Uint8Array): SessionKey {
  const pub = publicKeyOf(secret);
  return { secret, pub, address: addressOf(pub) };
}

export const newSessionKey = (): SessionKey => sessionKeyFrom(newKey());

/** The allowance resets every day. */
export const SESSION_PERIOD = 86_400;

/**
 * Gas the daily allowance pays for: a Join at 100 members measured 60M gas on
 * gnodev, sent with 20% more, so this covers four registrations and the small
 * calls around them (an Open measured 14.5–15.5M, the last one 80M).
 */
export const SESSION_DAY_GAS = 400_000_000n;

/**
 * Storage the allowance pays deposits for, in bytes: a Join stores 787 B and a
 * keepsake about 500 B (measured), with room for a few of each.
 */
export const SESSION_DAY_BYTES = 8_000n;

/** ugnot per stored byte: calculated from the realm upload (154 KB for 15.4 GNOT on gnodev). */
export const STORAGE_UGNOT_PER_BYTE = 100n;

/** Gas for registering or revoking a session through Adena. */
const SESSION_MSG_GAS = 10_000_000n;

export interface GasPrice {
  gas: bigint;
  ugnot: bigint;
}

/** The fee for some gas at a price, rounded up. */
export const feeFor = (gas: bigint, price: GasPrice): bigint => (gas * price.ugnot + price.gas - 1n) / price.gas;

/** The daily allowance at a gas price, in ugnot. */
export const dailyCap = (price: GasPrice): bigint => feeFor(SESSION_DAY_GAS, price) + SESSION_DAY_BYTES * STORAGE_UGNOT_PER_BYTE;

export const allowPath = (realm: string): string => `vm/exec:${realm}`;

export function createSessionMsg(main: string, key: SessionKey, realm: string, cap: bigint): CreateSessionMsg {
  return {
    typeUrl: MSG_CREATE_SESSION,
    creator: main,
    sessionKey: key.pub,
    expiresAt: 0n,
    allowPaths: [allowPath(realm)],
    spendLimit: `${cap}ugnot`,
    spendPeriod: BigInt(SESSION_PERIOD),
  };
}

export const revokeSessionMsg = (main: string, key: SessionKey): RevokeSessionMsg => ({ typeUrl: MSG_REVOKE_SESSION, creator: main, sessionKey: key.pub });

export type SessionState =
  | { state: "ready"; account: SessionAccount; left: bigint }
  /** Not registered (or revoked). */
  | { state: "missing" }
  | { state: "expired" }
  /** Registered for other realms only. */
  | { state: "elsewhere" }
  /** Today's allowance cannot pay for `need` more. */
  | { state: "spent"; resetsAt: number };

/** Whether the key can sign a call that may spend `need` ugnot, at blockTime. The chain checks it all again. */
export function judgeSession(account: SessionAccount | null, realm: string, blockTime: number, need: bigint): SessionState {
  if (!account) return { state: "missing" };
  if (account.expiresAt > 0 && blockTime >= account.expiresAt) return { state: "expired" };
  if (!account.allowPaths.includes(allowPath(realm)) && !account.allowPaths.includes("*")) return { state: "elsewhere" };
  const fresh = account.spendPeriod > 0 && blockTime >= account.spendReset + account.spendPeriod;
  const left = account.spendLimit - (fresh ? 0n : account.spendUsed);
  if (left < need) return { state: "spent", resetsAt: account.spendPeriod > 0 ? account.spendReset + account.spendPeriod : 0 };
  return { state: "ready", account, left };
}

/** What the key may spend in one call, for judging: the fee for a large Join plus its deposit. */
export const callNeed = (price: GasPrice): bigint => feeFor(72_000_000n, price) + 1_000n * STORAGE_UGNOT_PER_BYTE;

/** Reads the key's state on chain. */
export async function sessionState(rpc: Rpc, realm: string, main: string, key: SessionKey): Promise<SessionState> {
  const [account, price, latest] = await Promise.all([rpc.sessionAccount(main, key.address), rpc.gasPrice(), rpc.latest()]);
  return judgeSession(account, realm, latest.time, callNeed(price));
}

/** A line the UI can show about what this browser may sign. */
export function sessionLine(s: SessionState, ugnotPerGnot = 1_000_000n): string {
  const gnot = (u: bigint) => `${u / ugnotPerGnot}.${String(u % ugnotPerGnot).padStart(6, "0").slice(0, 2)} GNOT`;
  switch (s.state) {
    case "ready":
      return `This browser can sign Blind Hat steps for you, up to ${gnot(s.left)} more today.`;
    case "missing":
      return "This browser cannot sign for you yet. One Adena approval sets it up.";
    case "expired":
      return "This browser's signing key has expired. One Adena approval sets up a new one.";
    case "elsewhere":
      return "This browser's signing key is for another app. One Adena approval sets up one for Blind Hat.";
    case "spent":
      return "This browser's signing key has used today's allowance. Adena will ask for each step until it resets.";
  }
}

// --- Keeping the key

const storeKey = (chainId: string, main: string): string => `bh1:session:${chainId}:${main}`;

export async function loadSessionKey(vault: Vault, chainId: string, main: string): Promise<SessionKey | null> {
  const hex = await vault.get(storeKey(chainId, main));
  return hex ? sessionKeyFrom(keyFromHex(hex)) : null;
}

export const saveSessionKey = (vault: Vault, chainId: string, main: string, key: SessionKey): Promise<void> => vault.put(storeKey(chainId, main), keyToHex(key.secret));

export const forgetSessionKey = (vault: Vault, chainId: string, main: string): Promise<void> => vault.delete(storeKey(chainId, main));

// --- Registering

/** Registers a session key with the wallet's own key (Node and tests). */
export async function registerWithKey(rpc: Rpc, chainId: string, walletKey: Uint8Array, main: string, key: SessionKey, realm: string): Promise<string> {
  const msg = createSessionMsg(main, key, realm, dailyCap(await rpc.gasPrice()));
  const sent = await sendMsg({ rpc, chainId, key: walletKey }, msg);
  if (sent.error !== null) throw new Problem("refused", sent.error);
  return sent.hash;
}

/** Revokes a session key with the wallet's own key (Node and tests). */
export async function revokeWithKey(rpc: Rpc, chainId: string, walletKey: Uint8Array, main: string, key: SessionKey): Promise<string> {
  const sent = await sendMsg({ rpc, chainId, key: walletKey }, revokeSessionMsg(main, key));
  if (sent.error !== null) throw new Problem("refused", sent.error);
  return sent.hash;
}

/** Adena pays the fee it is told: twice the price, so a rise between read and block does not refuse it. */
const adenaFee = async (rpc: Rpc): Promise<{ gasWanted: number; gasFee: string }> => ({
  gasWanted: Number(SESSION_MSG_GAS),
  gasFee: `${feeFor(SESSION_MSG_GAS, await rpc.gasPrice()) * 2n}ugnot`,
});

/**
 * One Adena approval: registers key for this realm only, with no expiry and
 * the daily allowance. Returns "unsupported" when this Adena cannot sign a
 * session message, so the app falls back to a popup per call.
 */
export async function registerWithAdena(client: AdenaClient, rpc: Rpc, main: string, key: SessionKey, realm: string): Promise<{ hash: string } | "unsupported"> {
  const cap = dailyCap(await rpc.gasPrice());
  const message = {
    messages: [
      {
        type: MSG_CREATE_SESSION,
        value: {
          creator: main,
          session_key: adenaSessionKey(key.pub),
          expires_at: "0",
          allow_paths: [allowPath(realm)],
          spend_limit: `${cap}ugnot`,
          spend_period: String(SESSION_PERIOD),
        },
      },
    ],
    ...(await adenaFee(rpc)),
  };
  try {
    const hash = await contract(client, message);
    await landed(rpc, hash, "");
    return { hash };
  } catch (e) {
    if (e instanceof Problem && e.kind === "wallet" && /cannot sign that/.test(e.message)) return "unsupported";
    throw e;
  }
}

/** One Adena approval: revokes key. */
export async function revokeWithAdena(client: AdenaClient, rpc: Rpc, main: string, key: SessionKey): Promise<string> {
  const message = {
    messages: [{ type: MSG_REVOKE_SESSION, value: { creator: main, session_key: adenaSessionKey(key.pub) } }],
    ...(await adenaFee(rpc)),
  };
  const hash = await contract(client, message);
  await landed(rpc, hash, "");
  return hash;
}
