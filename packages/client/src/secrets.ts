// A member's secrets for one round. Everything comes from a 16-byte seed: the
// two key scalars, and a salt for each commitment (Join, then each Mix). So the
// seed is all that must be kept, and the recovery code is just the seed with a
// checksum that also names the round and wallet.
//
// The seed is written to the vault before the Join is sent, so a closed tab
// never loses a registration.
import { type Rng, type Secrets, newSecrets } from "@blind-hat/crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { Problem } from "./errors.ts";
import type { Vault } from "./vault.ts";

export const SEED_BYTES = 16;

/** What the vault keeps for a wallet in a round. */
export interface RoundSecret {
  v: 1;
  chainId: string;
  realm: string;
  round: number;
  wallet: string;
  /** hex */
  seed: string;
  /** Unix seconds when it was made or restored. */
  savedAt: number;
}

export interface RoundAt {
  chainId: string;
  realm: string;
  round: number;
  wallet: string;
}

/** A deterministic stream from the seed: SHA-256 of seed, label and a counter. */
export function seedRng(seed: Uint8Array, label: string): Rng {
  let counter = 0;
  let pool = new Uint8Array(0);
  return (length: number) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      if (pool.length === 0) pool = sha256(concatBytes(seed, utf8ToBytes(`blindhat/${label}/${counter++}`)));
      out[i] = pool[0]!;
      pool = pool.subarray(1);
    }
    return out;
  };
}

export const newSeed = (): Uint8Array => randomBytes(SEED_BYTES);

export function newRoundSecret(at: RoundAt, now = Math.floor(Date.now() / 1000), seed = newSeed()): RoundSecret {
  return { v: 1, ...at, seed: bytesToHex(seed), savedAt: now };
}

export const seedOf = (s: RoundSecret): Uint8Array => hexToBytes(s.seed);

/** The key scalars. */
export const secretsOf = (s: RoundSecret): Secrets => newSecrets(seedRng(seedOf(s), "keys"));

/** The salt for the i-th commitment (0 for the Join, then one per Mix). */
export const saltAt = (s: RoundSecret, i: number): Uint8Array => sha256(concatBytes(seedOf(s), utf8ToBytes(`blindhat/salt/${i}`)));

const MAX_SALTS = 64;

/** Which commitment a salt hash (hex) is, or -1. */
export function saltIndex(s: RoundSecret, saltHash: string): number {
  for (let i = 0; i < MAX_SALTS; i++) if (bytesToHex(sha256(saltAt(s, i))) === saltHash) return i;
  return -1;
}

/** The salt behind a salt hash (hex), or null when this seed did not make it. */
export function saltFor(s: RoundSecret, saltHash: string): Uint8Array | null {
  const i = saltIndex(s, saltHash);
  return i < 0 ? null : saltAt(s, i);
}

/** The salt for the next commitment, after the one the realm holds (hex hash, "" for none). */
export function nextSalt(s: RoundSecret, currentHash: string): Uint8Array {
  const i = currentHash === "" ? -1 : saltIndex(s, currentHash);
  return saltAt(s, i + 1);
}

// --- Keeping

export const secretKey = (at: RoundAt): string => `bh1:round:${at.chainId}:${at.realm}:${at.wallet}:${at.round}`;

export const saveSecret = (vault: Vault, s: RoundSecret): Promise<void> => vault.put(secretKey(s), JSON.stringify(s));

export async function loadSecret(vault: Vault, at: RoundAt): Promise<RoundSecret | null> {
  const raw = await vault.get(secretKey(at));
  if (!raw) return null;
  const s = JSON.parse(raw) as RoundSecret;
  return s.v === 1 && /^[0-9a-f]{32}$/.test(s.seed) ? s : null;
}

/** Loads the secret or says plainly what is missing. */
export async function needSecret(vault: Vault, at: RoundAt): Promise<RoundSecret> {
  const s = await loadSecret(vault, at);
  if (!s) throw new Problem("missing", "This browser does not hold your secrets for this round. Restore them from your recovery code.");
  return s;
}

// --- The recovery code: Crockford base32, grouped by four, with a 3-byte
// checksum over the seed and the round it belongs to.

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CHECK_BYTES = 3;
const PREFIX = "BH1";

function checksum(at: RoundAt, seed: Uint8Array): Uint8Array {
  return sha256(concatBytes(utf8ToBytes(`blindhat-recovery/1|${at.chainId}|${at.realm}|${at.round}|${at.wallet}|`), seed)).subarray(0, CHECK_BYTES);
}

function toBase32(b: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of b) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(s: string, bytes: number): Uint8Array | null {
  const out = new Uint8Array(bytes);
  let bits = 0;
  let value = 0;
  let n = 0;
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    value = ((value << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      if (n === bytes) return null;
      out[n++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return n === bytes ? out : null;
}

/** The code to show once at registration, such as "BH1-K7QF-2M9A-…". */
export function recoveryCode(s: RoundSecret): string {
  const seed = seedOf(s);
  const body = toBase32(concatBytes(seed, checksum(s, seed)));
  return [PREFIX, ...(body.match(/.{1,4}/g) ?? [])].join("-");
}

/**
 * Reads a recovery code for this round and wallet. Spaces, dashes and case do
 * not matter, and O, I and L read as 0, 1 and 1. Throws Problem when the code
 * is mistyped or belongs to another round or wallet.
 */
export function restoreFromCode(code: string, at: RoundAt, now = Math.floor(Date.now() / 1000)): RoundSecret {
  let body = code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (body.startsWith(PREFIX)) body = body.slice(PREFIX.length);
  const b = fromBase32(body, SEED_BYTES + CHECK_BYTES);
  if (!b) throw new Problem("precheck", "That recovery code is not complete. Check it and try again.");
  const seed = b.subarray(0, SEED_BYTES);
  const want = checksum(at, seed);
  if (want.some((x, i) => x !== b[SEED_BYTES + i])) throw new Problem("precheck", "That recovery code is mistyped, or it is for another round or wallet.");
  return newRoundSecret(at, now, seed);
}
