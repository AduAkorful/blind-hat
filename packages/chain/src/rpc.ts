// A small JSON-RPC client for a gno.land node: blocks, results, queries,
// simulation and broadcasting.
import { fromBase64 as b64, toBase64 as toB64 } from "@blind-hat/crypto";
import { BYTES, Reader, VARINT } from "./wire.ts";

export class RpcError extends Error {}

/** A query or transaction the chain refused, with its log. */
export class ChainError extends Error {
  readonly log: string;
  constructor(message: string, log: string) {
    super(message);
    this.log = log;
  }
}

interface ResponseBase {
  Error: { "@type": string; value?: string } | null;
  Data: string | null;
  Events: unknown[] | null;
  Log: string;
  Info: string;
}

export interface BlockTx {
  /** The transaction's place in its block. */
  index: number;
  bytes: Uint8Array;
  /** null when it succeeded. */
  error: string | null;
  gasUsed: bigint;
  events: unknown[];
}

export interface Block {
  height: number;
  /** Unix seconds. */
  time: number;
  txs: BlockTx[];
}

export interface Broadcast {
  hash: string;
  height: number;
  gasUsed: bigint;
  error: string | null;
  log: string;
  /** The realm's events, as block results carry them. */
  events: unknown[];
  /** What the call returned, as gno prints it, such as "(3 uint64)". */
  data: string;
}

/** A session key's account under its master wallet (tm2 BaseSessionAccount). */
export interface SessionAccount {
  accountNumber: bigint;
  sequence: bigint;
  /** Unix seconds; 0 means no expiry. */
  expiresAt: number;
  /** ugnot the key may spend per period, fees and storage deposits included. */
  spendLimit: bigint;
  spendUsed: bigint;
  /** Seconds; 0 makes the limit a lifetime cap. */
  spendPeriod: number;
  /** Unix seconds: when the current period began. */
  spendReset: number;
  allowPaths: string[];
}

const ugnotIn = (coins: unknown): bigint => {
  const m = typeof coins === "string" ? /(?:^|,)(\d+)ugnot(?:,|$)/.exec(coins) : null;
  return m ? BigInt(m[1]!) : 0n;
};
const num = (v: unknown): number => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : typeof v === "number" ? v : 0);

/** Reads `auth/accounts/<main>/session/<key>` JSON; null when there is no such session. */
export function parseSessionAccount(raw: string): SessionAccount | null {
  if (!raw || raw === "null") return null;
  const j = JSON.parse(raw) as {
    BaseSessionAccount?: { BaseAccount?: { account_number?: unknown; sequence?: unknown }; expires_at?: unknown; spend_limit?: unknown; spend_used?: unknown; spend_period?: unknown; spend_reset?: unknown };
    allow_paths?: unknown;
  } | null;
  const base = j?.BaseSessionAccount;
  if (!base?.BaseAccount) return null;
  return {
    accountNumber: BigInt(num(base.BaseAccount.account_number)),
    sequence: BigInt(num(base.BaseAccount.sequence)),
    expiresAt: num(base.expires_at),
    spendLimit: ugnotIn(base.spend_limit),
    spendUsed: ugnotIn(base.spend_used),
    spendPeriod: num(base.spend_period),
    spendReset: num(base.spend_reset),
    allowPaths: Array.isArray(j!.allow_paths) ? j!.allow_paths.filter((p): p is string => typeof p === "string") : [],
  };
}

/** A committed transaction looked up by hash. */
export interface TxResult {
  height: number;
  index: number;
  error: string | null;
  log: string;
  gasUsed: bigint;
  events: unknown[];
  data: string;
}

const text = (b64data: string | null | undefined): string => (b64data ? new TextDecoder().decode(b64(b64data)) : "");

/** A transaction hash as hex, from hex (with or without 0x) or base64. */
export function hashHex(hash: string): string {
  if (/^(?:0x)?[0-9a-f]{64}$/i.test(hash)) return hash.replace(/^0x/i, "").toLowerCase();
  return [...b64(hash)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** The error text of a response, or null when it succeeded. */
function errorOf(rb: ResponseBase): string | null {
  if (!rb.Error) return null;
  const first = rb.Log.split("\n").find((l) => l.trim() !== "" && !l.startsWith("--=")) ?? "";
  return rb.Error.value ?? (first || rb.Error["@type"]);
}

export class Rpc {
  readonly url: string;
  private id = 0;

  constructor(url: string) {
    this.url = url.replace(/\/$/, "");
  }

  async call<T>(method: string, params: Record<string, unknown>): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
      });
    } catch (e) {
      throw new RpcError(`${method}: cannot reach ${this.url}: ${(e as Error).message}`);
    }
    if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status}`);
    const j = (await res.json()) as { result?: T; error?: { message: string; data?: string } };
    if (j.error) throw new RpcError(`${method}: ${j.error.message} ${j.error.data ?? ""}`.trim());
    return j.result as T;
  }

  async height(): Promise<number> {
    const s = await this.call<{ sync_info: { latest_block_height: string } }>("status", {});
    return Number(s.sync_info.latest_block_height);
  }

  /** A block with each transaction's result. */
  async block(height: number): Promise<Block> {
    const [b, r] = await Promise.all([
      this.call<{ block: { header: { time: string }; data: { txs: string[] | null } } }>("block", { height: String(height) }),
      this.call<{ results: { deliver_tx: { ResponseBase: ResponseBase; GasUsed: string }[] | null } }>("block_results", { height: String(height) }),
    ]);
    const results = r.results.deliver_tx ?? [];
    const txs = (b.block.data.txs ?? []).map((t, index) => {
      const res = results[index];
      return {
        index,
        bytes: b64(t),
        error: res ? errorOf(res.ResponseBase) : "no result",
        gasUsed: BigInt(res?.GasUsed ?? 0),
        events: res?.ResponseBase.Events ?? [],
      };
    });
    return { height, time: Math.floor(Date.parse(b.block.header.time) / 1000), txs };
  }

  /** Runs an ABCI query and returns its data, or throws ChainError. */
  async query(path: string, data: string | Uint8Array = ""): Promise<Uint8Array> {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    const r = await this.call<{ response: { ResponseBase: ResponseBase; Value: string | null } }>("abci_query", { path, data: toB64(bytes) });
    const rb = r.response.ResponseBase;
    const err = errorOf(rb);
    if (err !== null) throw new ChainError(`${path}: ${err}`, rb.Log);
    return b64(rb.Data ?? r.response.Value ?? "");
  }

  async queryText(path: string, data = ""): Promise<string> {
    return new TextDecoder().decode(await this.query(path, data));
  }

  /** What a realm's Render returns for path. */
  qrender(pkg: string, path: string): Promise<string> {
    return this.queryText("vm/qrender", `${pkg}:${path}`);
  }

  /** Evaluates an expression in a package, such as `Fn(1)`. */
  qeval(pkg: string, expr: string): Promise<string> {
    return this.queryText("vm/qeval", `${pkg}.${expr}`);
  }

  /** An account's number and next sequence; zeros for an account the chain has not seen. */
  async account(address: string): Promise<{ accountNumber: bigint; sequence: bigint; coins: string }> {
    const j = JSON.parse(await this.queryText(`auth/accounts/${address}`)) as { BaseAccount?: { account_number: string; sequence: string; coins: string } } | null;
    const a = j?.BaseAccount;
    return { accountNumber: BigInt(a?.account_number ?? 0), sequence: BigInt(a?.sequence ?? 0), coins: a?.coins ?? "" };
  }

  /** A session key's account, or null when the wallet has no such session. */
  async sessionAccount(main: string, sessionAddr: string): Promise<SessionAccount | null> {
    try {
      return parseSessionAccount(await this.queryText(`auth/accounts/${main}/session/${sessionAddr}`));
    } catch (e) {
      if (e instanceof ChainError && /session not found|unknown session|SessionNotFound|not found/i.test(e.message + e.log)) return null;
      throw e;
    }
  }

  /** A committed transaction by hash (hex or base64), or null while it is not in a block. */
  async tx(hash: string): Promise<TxResult | null> {
    const hex = hashHex(hash);
    const bytes = Uint8Array.from(hex.match(/../g)!.map((h) => Number.parseInt(h, 16)));
    let r: { height: string; index: number; tx_result: { ResponseBase: ResponseBase; GasUsed: string } };
    try {
      r = await this.call("tx", { hash: toB64(bytes) });
    } catch (e) {
      if (e instanceof RpcError && /not found|could not find/i.test(e.message)) return null;
      throw e;
    }
    const rb = r.tx_result.ResponseBase;
    return { height: Number(r.height), index: r.index, error: errorOf(rb), log: rb.Log, gasUsed: BigInt(r.tx_result.GasUsed ?? 0), events: rb.Events ?? [], data: text(rb.Data) };
  }

  /** The transactions waiting to go into a block, as this node sees them (a hundred at most). */
  async queue(): Promise<Uint8Array[]> {
    const r = await this.call<{ txs: string[] | null }>("unconfirmed_txs", { limit: "100" });
    return (r.txs ?? []).map((t) => b64(t));
  }

  /** The latest block's height and time (unix seconds). */
  async latest(): Promise<{ height: number; time: number }> {
    const s = await this.call<{ sync_info: { latest_block_height: string; latest_block_time: string } }>("status", {});
    return { height: Number(s.sync_info.latest_block_height), time: Math.floor(Date.parse(s.sync_info.latest_block_time) / 1000) };
  }

  /** ugnot per `gas` units of gas, as the chain prices it now. */
  async gasPrice(): Promise<{ gas: bigint; ugnot: bigint }> {
    const j = JSON.parse(await this.queryText("auth/gasprice")) as { gas: string; price: string };
    const m = /^(\d+)ugnot$/.exec(j.price);
    if (!m) throw new RpcError(`unexpected gas price ${j.price}`);
    return { gas: BigInt(j.gas), ugnot: BigInt(m[1]!) };
  }

  /** Runs a signed transaction without committing it. */
  async simulate(tx: Uint8Array): Promise<{ gasUsed: bigint; error: string | null; log: string }> {
    const v = await this.query(".app/simulate", tx);
    // An amino sdk.Result: ResponseBase (1), GasWanted (2), GasUsed (3).
    const r = new Reader(v);
    let gasUsed = 0n;
    let error: string | null = null;
    let log = "";
    for (let k = r.key(); k; k = r.key()) {
      if (k.field === 1 && k.type === BYTES) {
        const rb = new Reader(r.bytes());
        for (let f = rb.key(); f; f = rb.key()) {
          if (f.field === 1 && f.type === BYTES) {
            rb.bytes();
            error = "failed";
          } else if (f.field === 4 && f.type === BYTES) log = rb.string();
          else rb.skip(f.type);
        }
      } else if (k.field === 3 && k.type === VARINT) gasUsed = r.varint();
      else r.skip(k.type);
    }
    if (error !== null) error = log.split("\n").find((l) => l.trim() !== "" && !l.startsWith("--=")) ?? error;
    return { gasUsed, error, log };
  }

  /** Sends a signed transaction and waits for its block. */
  async broadcast(tx: Uint8Array): Promise<Broadcast> {
    const r = await this.call<{
      check_tx: { ResponseBase: ResponseBase };
      deliver_tx: { ResponseBase: ResponseBase; GasUsed: string };
      hash: string;
      height: string;
    }>("broadcast_tx_commit", { tx: toB64(tx) });
    const check = errorOf(r.check_tx.ResponseBase);
    const deliver = check === null ? errorOf(r.deliver_tx.ResponseBase) : null;
    return {
      hash: r.hash,
      height: Number(r.height),
      gasUsed: BigInt(r.deliver_tx?.GasUsed ?? 0),
      error: check ?? deliver,
      log: check !== null ? r.check_tx.ResponseBase.Log : r.deliver_tx.ResponseBase.Log,
      events: check === null ? (r.deliver_tx.ResponseBase.Events ?? []) : [],
      data: check === null ? text(r.deliver_tx.ResponseBase.Data) : "",
    };
  }
}
