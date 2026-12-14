// Adena, the gno.land browser wallet, behind the Signer interface. The page
// passes in the injected object; nothing here touches the DOM. The response
// shapes were checked against Adena 1.22.5.
import { type Rpc, Writer } from "@blind-hat/chain";
import { Problem, Unconfirmed, realmSentence } from "./errors.ts";
import { type CallResult, type Signer, eventsOf } from "./signer.ts";

/** The injected Adena response. */
export interface AdenaResponse {
  code?: number;
  status?: string;
  type?: string;
  message?: string;
  data?: unknown;
}

/** What the page's window.adena offers, bound. */
export interface AdenaClient {
  establish(name: string): Promise<AdenaResponse>;
  account(): Promise<AdenaResponse>;
  switchNetwork(chainId: string): Promise<AdenaResponse>;
  /** DoContract: any message list, with an optional fee. */
  contract(message: unknown): Promise<AdenaResponse>;
  /** Calls back when the active account or network changes. */
  on?(event: "changedAccount" | "changedNetwork", callback: () => void): void;
}

interface Injected {
  AddEstablish?: (name: string) => Promise<AdenaResponse>;
  GetAccount?: () => Promise<AdenaResponse>;
  SwitchNetwork?: (chainId: string) => Promise<AdenaResponse>;
  DoContract?: (message: unknown) => Promise<AdenaResponse>;
  On?: (event: string, callback: (value: unknown) => void) => void;
}

/** Wraps an injected window.adena, or returns null when it is missing or too old. */
export function adenaFrom(injected: unknown): AdenaClient | null {
  const a = injected as Injected | undefined;
  if (!a?.AddEstablish || !a.GetAccount || !a.SwitchNetwork || !a.DoContract) return null;
  const on = a.On?.bind(a);
  return {
    establish: a.AddEstablish.bind(a),
    account: a.GetAccount.bind(a),
    switchNetwork: a.SwitchNetwork.bind(a),
    contract: a.DoContract.bind(a),
    ...(on
      ? {
          on(event, callback) {
            try {
              on(event, () => callback());
            } catch {
              // Older builds have no events; the page asks again when it regains focus.
            }
          },
        }
      : {}),
  };
}

export type Judged = { kind: "ok" } | { kind: "sent"; hash: string } | { kind: "problem"; problem: Problem };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Reads an Adena response as success, a hash, or a Problem. */
export function judge(r: AdenaResponse): Judged {
  const type = r.type ?? "";
  const failure = r.status === "failure" || (typeof r.code === "number" && r.code !== 0);
  // Adena 1.22.5 answers a DoContract that landed with TRANSACTION_SUCCESS.
  if (!failure && (type === "TRANSACTION_SUCCESS" || type === "TRANSACTION_SENT" || type === "TRANSACTION_BROADCAST_SUCCESS")) {
    const hash = isRecord(r.data) && typeof r.data.hash === "string" ? r.data.hash : "";
    return hash ? { kind: "sent", hash } : { kind: "problem", problem: new Problem("wallet", "The wallet did not return a transaction hash.") };
  }
  if (type === "ALREADY_CONNECTED" || type === "REDUNDANT_CHANGE_REQUEST") return { kind: "ok" };
  if (!failure && (type === "CONNECTION_SUCCESS" || type === "GET_ACCOUNT" || type === "SWITCH_NETWORK_SUCCESS")) return { kind: "ok" };
  const p = (kind: ConstructorParameters<typeof Problem>[0], message: string): Judged => ({ kind: "problem", problem: new Problem(kind, message) });
  if (type === "WALLET_LOCKED" || r.code === 2000) return p("wallet", "Adena is locked. Unlock it and try again.");
  if (type === "NO_ACCOUNT" || r.code === 3002) return p("wallet", "Adena has no account yet.");
  if (type === "TRANSACTION_REJECTED" || type === "CONNECTION_REJECTED" || type === "SWITCH_NETWORK_REJECTED" || type === "SIGN_REJECTED" || r.code === 4000) {
    return p("rejected", "You declined in Adena.");
  }
  if (type === "NOT_CONNECTED" || r.code === 1000) return p("wallet", "Adena has not connected to this page.");
  if (type === "INVALID_FORMAT" || r.code === 1002) return p("wallet", "This version of Adena cannot sign that.");
  // A refusal the wallet simulated carries the realm's panic and a stack trace. Keep the sentence.
  const message = r.message || "Adena could not complete that.";
  return message.includes("panic: ") ? p("refused", realmSentence(message)) : p("wallet", message);
}

export interface Account {
  address: string;
  chainId: string;
}

function readAccount(r: AdenaResponse): Account | null {
  if (!isRecord(r.data) || typeof r.data.address !== "string" || typeof r.data.chainId !== "string") return null;
  return { address: r.data.address, chainId: r.data.chainId };
}

/** The active account, checked to be on chainId. Throws Problem. */
export async function accountOn(client: AdenaClient, chainId: string): Promise<Account> {
  const r = await client.account();
  const j = judge(r);
  if (j.kind === "problem") throw j.problem;
  const account = readAccount(r);
  if (!account) throw new Problem("wallet", "Adena did not return an account.");
  if (account.chainId !== chainId) throw new Problem("wallet", `Adena is on ${account.chainId}. Switch it to ${chainId}.`);
  return account;
}

/** Asks Adena to connect to this site, then returns the account. Throws Problem. */
export async function connect(client: AdenaClient, chainId: string, site = "Blind Hat"): Promise<Account> {
  const j = judge(await client.establish(site));
  if (j.kind === "problem") throw j.problem;
  return accountOn(client, chainId);
}

/** Asks Adena to switch network, then returns the account. Throws Problem. */
export async function switchTo(client: AdenaClient, chainId: string): Promise<Account> {
  const j = judge(await client.switchNetwork(chainId));
  if (j.kind === "problem") throw j.problem;
  return accountOn(client, chainId);
}

const TX_WAIT_MS = 30_000;
const TX_POLL_MS = 1_000;

/** A sent transaction's result once a block holds it, or null while none does. Throws Problem when the chain refused it. */
export async function sentResult(rpc: Rpc, hash: string, pkg: string): Promise<CallResult | null> {
  const t = await rpc.tx(hash);
  if (!t) return null;
  if (t.error !== null) throw new Problem("refused", realmSentence(t.log.includes("panic: ") ? t.log : t.error));
  return { hash, height: t.height, gasUsed: t.gasUsed, events: eventsOf(t.events, pkg), data: t.data };
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Waits for a transaction Adena sent to show in a block, and reads its result. Throws Unconfirmed when none holds it in time. */
export async function landed(rpc: Rpc, hash: string, pkg: string, sleep: (ms: number) => Promise<unknown> = wait): Promise<CallResult> {
  const until = Date.now() + TX_WAIT_MS;
  for (;;) {
    const res = await sentResult(rpc, hash, pkg).catch((e: unknown) => {
      // A node that does not answer says nothing about the transaction; keep looking.
      if (e instanceof Problem) throw e;
      return null;
    });
    if (res) return res;
    if (Date.now() > until) throw new Unconfirmed(hash);
    await sleep(TX_POLL_MS);
  }
}

/** Blocks come every few seconds, so a last block this old suggests the network has stopped. */
const STALL_AFTER_S = 120;
const STALL_LOOK_MS = 8_000;

/**
 * When the network has stopped making blocks, the Unix time of its last one;
 * null while it runs. An old block alone could be this computer's clock, so it
 * also looks whether a new block comes.
 */
export async function stoppedSince(rpc: Pick<Rpc, "latest">, sleep: (ms: number) => Promise<unknown> = wait): Promise<number | null> {
  const first = await rpc.latest();
  if (Date.now() / 1000 - first.time < STALL_AFTER_S) return null;
  await sleep(STALL_LOOK_MS);
  const second = await rpc.latest();
  return second.height === first.height ? first.time : null;
}

/** Sends a message list through Adena and returns the hash. Throws Problem. */
export async function contract(client: AdenaClient, message: unknown): Promise<string> {
  const j = judge(await client.contract(message));
  if (j.kind === "problem") throw j.problem;
  if (j.kind === "ok") throw new Problem("wallet", "The wallet did not return a transaction hash.");
  return j.hash;
}

/** A Signer that asks Adena for every call. It checks the active account first. */
export function adenaSigner(client: AdenaClient, rpc: Rpc, chainId: string, address: string): Signer {
  return {
    kind: "adena",
    address,
    async call(c) {
      const current = await accountOn(client, chainId);
      if (current.address !== address) throw new Problem("wallet", "The active wallet in Adena changed. Connect again.");
      // A local chain only makes a block when something is sent, so it always looks stopped.
      if (chainId !== "dev" && (await stoppedSince(rpc).catch(() => null)) !== null) {
        throw new Problem("network", "The network has stopped making blocks. Nothing can be sent until it runs again.");
      }
      const hash = await contract(client, {
        messages: [{ type: "/vm.m_call", value: { caller: address, send: c.send ?? "", pkg_path: c.pkg, func: c.func, args: c.args } }],
      });
      c.onSent?.(hash);
      return landed(rpc, hash, c.pkg);
    },
  };
}

/** A session key as Adena's message wants it: the protobuf body of a PubKeySecp256k1. */
export const adenaSessionKey = (pub: Uint8Array): { type_url: string; value: Uint8Array } => ({
  type_url: "/tm.PubKeySecp256k1",
  value: new Writer().bytesField(1, pub).finish(),
});
