import { ed25519 } from "@noble/curves/ed25519.js";
import { type RoundRef, Transcript } from "./hash.ts";

/**
 * Single-use invite links. The host makes an ed25519 key per link, registers
 * its public key with the realm, and puts the secret key in the link. Whoever
 * opens the link signs their own address and name with it, so the request can
 * be relayed by someone else without the secret ever reaching the chain.
 */
export interface LinkKey {
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}

export function newLinkKey(seed?: Uint8Array): LinkKey {
  const { secretKey, publicKey } = ed25519.keygen(seed);
  return { secretKey, publicKey };
}

/** The bytes a link key signs. `realms/lib/bhcrypto` builds the same bytes. */
export const requestMessage = (ref: RoundRef, address: string, name: string): Uint8Array =>
  new Transcript("request").ref(ref).str(address).str(name).build();

export const signRequest = (secretKey: Uint8Array, ref: RoundRef, address: string, name: string): Uint8Array =>
  ed25519.sign(requestMessage(ref, address, name), secretKey);

export const verifyRequest = (publicKey: Uint8Array, ref: RoundRef, address: string, name: string, signature: Uint8Array): boolean =>
  ed25519.verify(signature, requestMessage(ref, address, name), publicKey);
