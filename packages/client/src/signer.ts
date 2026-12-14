// One interface for the three ways a call gets signed: Adena in the browser, a
// session key the browser holds, and a test key in Node.
import { type Rpc, type Sent, ChainError, RpcError, callerAddress, realmCall, sendCall } from "@blind-hat/chain";
import { Problem, chainSentence, realmSentence } from "./errors.ts";

export type SignerKind = "adena" | "session" | "key";

/** A realm event from the call's own result. */
export interface CallEvent {
  type: string;
  attrs: Record<string, string>;
}

export interface CallResult {
  hash: string;
  height: number;
  gasUsed: bigint;
  events: CallEvent[];
  /** What the call returned, as gno prints it, such as "(3 uint64)". */
  data: string;
}

export interface Call {
  pkg: string;
  func: string;
  args: string[];
  /** Coins sent with the call, such as "1000000ugnot"; "" for none. */
  send?: string;
  /** Told the transaction's hash as soon as the wallet has sent it, before it is in a block. Only Adena's signer calls it. */
  onSent?: (hash: string) => void;
}

export interface Signer {
  readonly kind: SignerKind;
  /** The wallet the call is made from. */
  readonly address: string;
  /** Sends the call and waits for its block. Throws Problem. */
  call(c: Call): Promise<CallResult>;
}

/** The events a call's result carries for one package. */
export function eventsOf(events: unknown[], pkg: string): CallEvent[] {
  const out: CallEvent[] = [];
  for (const e of events) {
    const ev = e as { type?: unknown; pkg_path?: unknown; attrs?: { key?: unknown; value?: unknown }[] };
    if (ev.pkg_path !== pkg || typeof ev.type !== "string") continue;
    const attrs: Record<string, string> = {};
    for (const a of ev.attrs ?? []) if (typeof a.key === "string" && typeof a.value === "string") attrs[a.key] = a.value;
    out.push({ type: ev.type, attrs });
  }
  return out;
}

/** Turns a failed send into a Problem in plain words. */
export function asProblem(e: unknown): Problem {
  if (e instanceof Problem) return e;
  if (e instanceof ChainError) {
    // A realm's panic is in the log; the chain's own refusals may name themselves in either.
    if (e.log.includes("panic: ")) return new Problem("refused", realmSentence(e.log));
    return new Problem("refused", chainSentence(`${e.message}\n${e.log}`));
  }
  if (e instanceof RpcError) return new Problem("network", "The chain could not be reached. Try again in a moment.");
  return new Problem("refused", (e as Error)?.message ?? String(e));
}

function result(sent: Sent, pkg: string): CallResult {
  if (sent.error !== null) throw new Problem("refused", chainSentence(sent.log.includes("panic: ") ? sent.log : sent.error));
  return { hash: sent.hash, height: sent.height, gasUsed: sent.gasUsed, events: eventsOf(sent.events, pkg), data: sent.data };
}

/**
 * Signs with a key held here. With main, the key is a session key signing for
 * that wallet; without, it is the wallet's own key (Node and tests only).
 */
export function keySigner(rpc: Rpc, chainId: string, key: Uint8Array, main?: string): Signer {
  const sender = { rpc, chainId, key, ...(main ? { main } : {}) };
  return {
    kind: main ? "session" : "key",
    address: callerAddress(sender),
    async call(c) {
      let sent: Sent;
      try {
        sent = await sendCall(sender, realmCall("", c.pkg, c.func, c.args, c.send ?? ""));
      } catch (e) {
        throw asProblem(e);
      }
      return result(sent, c.pkg);
    },
  };
}
