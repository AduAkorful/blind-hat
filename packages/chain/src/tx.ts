// gno.land transactions: amino binary as the chain stores them in blocks, and
// the signature payload, amino JSON with sorted keys. Only the shapes Blind Hat
// needs are spelled out; any other message is kept as raw bytes.
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { toBase64 } from "@blind-hat/crypto";
import { BYTES, Reader, VARINT, WireError, Writer } from "./wire.ts";
import { publicKeyOf } from "./key.ts";

export const MSG_CALL = "/vm.m_call";
export const PUBKEY_SECP256K1 = "/tm.PubKeySecp256k1";

export interface MsgCall {
  typeUrl: typeof MSG_CALL;
  caller: string;
  /** Coins as amino writes them, such as "1000ugnot"; "" for none. */
  send: string;
  maxDeposit: string;
  pkgPath: string;
  func: string;
  args: string[];
}

export const MSG_CREATE_SESSION = "/auth.m_create_session";
export const MSG_REVOKE_SESSION = "/auth.m_revoke_session";

/**
 * Registers a session key on the creator's account (tm2 auth). expiresAt 0
 * means no expiry; spendPeriod 0 makes spendLimit a lifetime cap.
 */
export interface CreateSessionMsg {
  typeUrl: typeof MSG_CREATE_SESSION;
  creator: string;
  /** The session key's 33-byte compressed secp256k1 public key. */
  sessionKey: Uint8Array;
  expiresAt: bigint;
  /** Such as "vm/exec:gno.land/r/…". */
  allowPaths: string[];
  /** Coins, such as "3000000ugnot". */
  spendLimit: string;
  spendPeriod: bigint;
}

export interface RevokeSessionMsg {
  typeUrl: typeof MSG_REVOKE_SESSION;
  creator: string;
  sessionKey: Uint8Array;
}

/** A message of another type, kept as it came. */
export interface OtherMsg {
  typeUrl: string;
  raw: Uint8Array;
}

export type Msg = MsgCall | CreateSessionMsg | RevokeSessionMsg | OtherMsg;

export interface Fee {
  gasWanted: bigint;
  /** One coin, such as "1000000ugnot". */
  gasFee: string;
}

export interface PubKey {
  typeUrl: string;
  /** For secp256k1, the 33-byte compressed key; otherwise the Any's raw value. */
  key: Uint8Array;
}

export interface Signature {
  pubKey: PubKey | null;
  signature: Uint8Array;
  /** A session key's address, for delegated signing; "" for the master key. */
  sessionAddr: string;
}

export interface Tx {
  msgs: Msg[];
  fee: Fee;
  signatures: Signature[];
  memo: string;
}

export const isCall = (m: Msg): m is MsgCall => m.typeUrl === MSG_CALL && "func" in m;

// --- Decoding

function decodeAny(b: Uint8Array): { typeUrl: string; value: Uint8Array } {
  const r = new Reader(b);
  let typeUrl = "";
  let value: Uint8Array = new Uint8Array();
  for (let k = r.key(); k; k = r.key()) {
    if (k.field === 1 && k.type === BYTES) typeUrl = r.string();
    else if (k.field === 2 && k.type === BYTES) value = r.bytes();
    else r.skip(k.type);
  }
  return { typeUrl, value };
}

function decodeMsgCall(b: Uint8Array): MsgCall {
  const r = new Reader(b);
  const m: MsgCall = { typeUrl: MSG_CALL, caller: "", send: "", maxDeposit: "", pkgPath: "", func: "", args: [] };
  for (let k = r.key(); k; k = r.key()) {
    if (k.type !== BYTES) {
      r.skip(k.type);
      continue;
    }
    switch (k.field) {
      case 1: m.caller = r.string(); break;
      case 2: m.send = r.string(); break;
      case 3: m.maxDeposit = r.string(); break;
      case 4: m.pkgPath = r.string(); break;
      case 5: m.func = r.string(); break;
      case 6: m.args.push(r.string()); break;
      default: r.skip(k.type);
    }
  }
  return m;
}

function decodeFee(b: Uint8Array): Fee {
  const r = new Reader(b);
  const f: Fee = { gasWanted: 0n, gasFee: "" };
  for (let k = r.key(); k; k = r.key()) {
    if (k.field === 1 && k.type === VARINT) f.gasWanted = r.varint();
    else if (k.field === 2 && k.type === BYTES) f.gasFee = r.string();
    else r.skip(k.type);
  }
  return f;
}

function decodePubKey(b: Uint8Array): PubKey {
  const { typeUrl, value } = decodeAny(b);
  if (typeUrl !== PUBKEY_SECP256K1) return { typeUrl, key: value };
  // A byte array that is not a struct is written as a struct of one field.
  const r = new Reader(value);
  let key: Uint8Array = new Uint8Array();
  for (let k = r.key(); k; k = r.key()) {
    if (k.field === 1 && k.type === BYTES) key = r.bytes();
    else r.skip(k.type);
  }
  return { typeUrl, key };
}

function decodeSignature(b: Uint8Array): Signature {
  const r = new Reader(b);
  const s: Signature = { pubKey: null, signature: new Uint8Array(), sessionAddr: "" };
  for (let k = r.key(); k; k = r.key()) {
    if (k.field === 1 && k.type === BYTES) s.pubKey = decodePubKey(r.bytes());
    else if (k.field === 2 && k.type === BYTES) s.signature = r.bytes();
    else if (k.field === 3 && k.type === BYTES) s.sessionAddr = r.string();
    else r.skip(k.type);
  }
  return s;
}

/** Decodes a transaction as it appears in a block. */
export function decodeTx(b: Uint8Array): Tx {
  const r = new Reader(b);
  const tx: Tx = { msgs: [], fee: { gasWanted: 0n, gasFee: "" }, signatures: [], memo: "" };
  for (let k = r.key(); k; k = r.key()) {
    if (k.type !== BYTES) {
      r.skip(k.type);
      continue;
    }
    switch (k.field) {
      case 1: {
        const { typeUrl, value } = decodeAny(r.bytes());
        tx.msgs.push(typeUrl === MSG_CALL ? decodeMsgCall(value) : { typeUrl, raw: value });
        break;
      }
      case 2: tx.fee = decodeFee(r.bytes()); break;
      case 3: tx.signatures.push(decodeSignature(r.bytes())); break;
      case 4: tx.memo = r.string(); break;
      default: r.skip(k.type);
    }
  }
  return tx;
}

// --- Encoding

function encodeAny(typeUrl: string, value: Uint8Array): Uint8Array {
  return new Writer().stringField(1, typeUrl).bytesField(2, value).finish();
}

function encodeMsg(m: Msg): Uint8Array {
  if (m.typeUrl === MSG_CREATE_SESSION && "spendPeriod" in m) {
    const w = new Writer()
      .stringField(1, m.creator)
      .bytesField(2, encodePubKey({ typeUrl: PUBKEY_SECP256K1, key: m.sessionKey }))
      .varintField(3, m.expiresAt);
    for (const p of m.allowPaths) w.stringField(4, p, true);
    return encodeAny(m.typeUrl, w.stringField(5, m.spendLimit).varintField(6, m.spendPeriod).finish());
  }
  if (m.typeUrl === MSG_REVOKE_SESSION && "sessionKey" in m) {
    return encodeAny(m.typeUrl, new Writer().stringField(1, m.creator).bytesField(2, encodePubKey({ typeUrl: PUBKEY_SECP256K1, key: m.sessionKey })).finish());
  }
  if (!isCall(m)) return encodeAny(m.typeUrl, (m as OtherMsg).raw);
  const w = new Writer()
    .stringField(1, m.caller)
    .stringField(2, m.send)
    .stringField(3, m.maxDeposit)
    .stringField(4, m.pkgPath)
    .stringField(5, m.func);
  for (const a of m.args) w.stringField(6, a, true);
  return encodeAny(MSG_CALL, w.finish());
}

function encodePubKey(p: PubKey): Uint8Array {
  if (p.typeUrl !== PUBKEY_SECP256K1) return encodeAny(p.typeUrl, p.key);
  return encodeAny(p.typeUrl, new Writer().bytesField(1, p.key).finish());
}

/** Encodes a transaction for broadcasting, byte for byte as gno does. */
export function encodeTx(tx: Tx): Uint8Array {
  const w = new Writer();
  for (const m of tx.msgs) w.bytesField(1, encodeMsg(m), true);
  w.bytesField(2, new Writer().varintField(1, tx.fee.gasWanted).stringField(2, tx.fee.gasFee).finish(), true);
  for (const s of tx.signatures) {
    const sw = new Writer();
    if (s.pubKey) sw.bytesField(1, encodePubKey(s.pubKey));
    sw.bytesField(2, s.signature).stringField(3, s.sessionAddr);
    w.bytesField(3, sw.finish(), true);
  }
  w.stringField(4, tx.memo);
  return w.finish();
}

// --- Signing

/**
 * Writes a JSON string as Go's encoding/json does: <, > and & as \u escapes,
 * and the line and paragraph separators escaped, because the chain re-encodes
 * the payload with it before checking a signature.
 */
function goString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (c < 0x20 || ch === "<" || ch === ">" || ch === "&" || c === 0x2028 || c === 0x2029) {
      out += "\\u" + c.toString(16).padStart(4, "0");
    } else out += ch;
  }
  return out + '"';
}

type Json = string | Json[] | { [k: string]: Json };

/** Go's json.Marshal of a decoded value: object keys sorted, no spaces. */
function goJson(v: Json): string {
  if (typeof v === "string") return goString(v);
  if (Array.isArray(v)) return "[" + v.map(goJson).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map((k) => goString(k) + ":" + goJson(v[k]!)).join(",") + "}";
}

/** Splits one coin, "1000ugnot", into its amount and denomination. */
export function parseCoin(c: string): { amount: bigint; denom: string } {
  if (c === "") return { amount: 0n, denom: "" };
  const m = /^(\d+)([a-z][a-z0-9/:._-]{2,127})$/.exec(c);
  if (!m) throw new WireError(`not a coin: ${c}`);
  return { amount: BigInt(m[1]!), denom: m[2]! };
}

const pubKeyJson = (key: Uint8Array): Json => ({ "@type": PUBKEY_SECP256K1, value: toBase64(key) });

function msgJson(m: Msg): Json {
  if (m.typeUrl === MSG_CREATE_SESSION && "spendPeriod" in m) {
    // amino's omitempty drops empty paths, an empty limit and a zero period.
    const j: { [k: string]: Json } = { "@type": m.typeUrl, creator: m.creator, session_key: pubKeyJson(m.sessionKey), expires_at: String(m.expiresAt) };
    if (m.allowPaths.length > 0) j.allow_paths = m.allowPaths;
    if (m.spendLimit !== "") j.spend_limit = m.spendLimit;
    if (m.spendPeriod !== 0n) j.spend_period = String(m.spendPeriod);
    return j;
  }
  if (m.typeUrl === MSG_REVOKE_SESSION && "sessionKey" in m) return { "@type": m.typeUrl, creator: m.creator, session_key: pubKeyJson(m.sessionKey) };
  if (!isCall(m)) throw new WireError(`cannot sign a ${m.typeUrl} message`);
  const j: { [k: string]: Json } = {
    "@type": MSG_CALL,
    caller: m.caller,
    send: m.send,
    max_deposit: m.maxDeposit,
    pkg_path: m.pkgPath,
    func: m.func,
  };
  if (m.args.length > 0) j.args = m.args; // amino's omitempty
  return j;
}

/** The bytes a signer signs, as tm2's std.GetSignaturePayload builds them. */
export function signPayload(tx: Tx, chainId: string, accountNumber: bigint, sequence: bigint): Uint8Array {
  const fee = parseCoin(tx.fee.gasFee);
  const doc: Json = {
    account_number: String(accountNumber),
    chain_id: chainId,
    fee: {
      amount: fee.amount === 0n ? [] : [{ amount: String(fee.amount), denom: fee.denom }],
      gas: String(tx.fee.gasWanted),
    },
    memo: tx.memo,
    msgs: tx.msgs.map(msgJson),
    sequence: String(sequence),
  };
  return new TextEncoder().encode(goJson(doc));
}

/**
 * Signs tx with a secp256k1 key, replacing any signatures it had. A session
 * key signs for its master wallet: pass the session key's own address, and
 * the session account's number and sequence.
 */
export function signTx(tx: Tx, privateKey: Uint8Array, chainId: string, accountNumber: bigint, sequence: bigint, sessionAddr = ""): Tx {
  // tm2 signs the SHA-256 of the payload, deterministically and with low S,
  // as noble does by default.
  const signature = secp256k1.sign(signPayload(tx, chainId, accountNumber, sequence), privateKey);
  return { ...tx, signatures: [{ pubKey: { typeUrl: PUBKEY_SECP256K1, key: publicKeyOf(privateKey) }, signature, sessionAddr }] };
}

/** Checks a secp256k1 signature over the payload, as the chain does. */
export function verifySignature(tx: Tx, i: number, chainId: string, accountNumber: bigint, sequence: bigint): boolean {
  const s = tx.signatures[i];
  if (!s?.pubKey || s.pubKey.typeUrl !== PUBKEY_SECP256K1) return false;
  return secp256k1.verify(s.signature, signPayload(tx, chainId, accountNumber, sequence), s.pubKey.key);
}
