// secp256k1 keys as gno.land wallets use them. The checking service signs its
// own Flag, Restore and relayed Request calls with one.
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { encodeAddress } from "./address.ts";

/** A fresh private key. */
export const newKey = (): Uint8Array => secp256k1.utils.randomSecretKey();

/** The 33-byte compressed public key. */
export const publicKeyOf = (privateKey: Uint8Array): Uint8Array => secp256k1.getPublicKey(privateKey, true);

/** The address of a compressed public key: RIPEMD-160 of its SHA-256. */
export const addressOf = (publicKey: Uint8Array): string => encodeAddress(ripemd160(sha256(publicKey)));

export const keyToHex = (k: Uint8Array): string => bytesToHex(k);

export function keyFromHex(hex: string): Uint8Array {
  const k = hexToBytes(hex.trim());
  if (k.length !== 32 || !secp256k1.utils.isValidSecretKey(k)) throw new Error("not a secp256k1 private key");
  return k;
}
