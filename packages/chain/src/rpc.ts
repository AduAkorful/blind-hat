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
    };
  }
}
