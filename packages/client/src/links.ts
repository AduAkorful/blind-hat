// Single-use invitation links. The link carries the secret half of an ed25519
// key after "#k=", which browsers never send to a server; the realm holds only
// the public half. Whoever opens the link signs their address and name with it.
import { type LinkKey, newLinkKey } from "@blind-hat/crypto";
import { Problem } from "./errors.ts";
import type { Vault } from "./vault.ts";

const toB64url = (b: Uint8Array): string => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromB64url = (s: string): Uint8Array => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

/** The app path of a round: "/r/<id>". */
export const roundPath = (id: number): string => `/r/${id}`;

/** The link for a round and link key, such as https://app.example/r/12#k=… */
export const linkUrl = (base: string, round: number, key: LinkKey): string => `${base.replace(/\/$/, "")}${roundPath(round)}#k=${toB64url(key.secretKey)}`;

/** Reads a round id and, for a link invitation, its key from a URL or path. Null when it is not a round address. */
export function parseLink(url: string): { round: number; key: LinkKey | null } | null {
  const m = /\/r\/([1-9]\d{0,15})(?:[/?][^#]*)?(?:#(.*))?$/.exec(url);
  if (!m) return null;
  const round = Number(m[1]);
  const k = new URLSearchParams(m[2] ?? "").get("k");
  if (!k) return { round, key: null };
  let secret: Uint8Array;
  try {
    secret = fromB64url(k);
  } catch {
    throw new Problem("precheck", "This invitation link is damaged. Ask the host for it again.");
  }
  if (secret.length !== 32) throw new Problem("precheck", "This invitation link is damaged. Ask the host for it again.");
  return { round, key: newLinkKey(secret) };
}

export const linkKeyHex = (key: LinkKey): string => Array.from(key.publicKey, (b) => b.toString(16).padStart(2, "0")).join("");

// --- The host keeps the links they made, so they can copy them again.

export interface KeptLink {
  /** Secret key, base64url. */
  k: string;
  made: number;
}

const linksKey = (chainId: string, realm: string, round: number): string => `bh1:links:${chainId}:${realm}:${round}`;

export async function keptLinks(vault: Vault, chainId: string, realm: string, round: number): Promise<LinkKey[]> {
  const raw = await vault.get(linksKey(chainId, realm, round));
  return raw ? (JSON.parse(raw) as KeptLink[]).map((l) => newLinkKey(fromB64url(l.k))) : [];
}

export async function keepLinks(vault: Vault, chainId: string, realm: string, round: number, keys: LinkKey[], now: number): Promise<void> {
  const raw = await vault.get(linksKey(chainId, realm, round));
  const old = raw ? (JSON.parse(raw) as KeptLink[]) : [];
  await vault.put(linksKey(chainId, realm, round), JSON.stringify([...old, ...keys.map((k) => ({ k: toB64url(k.secretKey), made: now }))]));
}
