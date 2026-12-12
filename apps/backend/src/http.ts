// The service's HTTP API: JSON for the app, everything read from the index.
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { isAddress, matchChange } from "@blind-hat/chain";
import { toBase64 } from "@blind-hat/crypto";
import { changeKey, openKey } from "./checker.ts";
import type { Store } from "./store.ts";
import { notices } from "@blind-hat/client/notify";
import { type RelayRequest, type RelayResult, parseRelay } from "./relay.ts";

export interface Api {
  store: Store;
  corsOrigin: string;
  checker: string | null;
  status(): { height: number; tip: number; queued: number; checking: number };
  relay(req: RelayRequest, ip: string): Promise<RelayResult>;
}

const MAX_BODY = 4096;

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(res: ServerResponse, cors: string, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": cors,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > MAX_BODY) throw new HttpError(413, "body too large");
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "body is not JSON");
  }
}

const roundId = (s: string): number => {
  if (!/^[1-9]\d{0,15}$/.test(s)) throw new HttpError(400, "not a round id");
  return Number(s);
};

/** The round with the service's check status for each live change and Open. */
async function roundWithChecks(api: Api, id: number): Promise<unknown> {
  const round = await api.store.round(id);
  if (!round) throw new HttpError(404, "no such round");
  const checks = new Map((await api.store.checks(id)).map((c) => [c.key, c]));
  const view = (key: string) => {
    const c = checks.get(key);
    return c ? { status: c.status, finding: c.finding, error: c.error, ms: Math.round(c.ms), flagTx: c.flagTx, flagError: c.flagError } : { status: "pending" };
  };
  return {
    round,
    checker: api.checker,
    checks: {
      changes: round.live.map((c) => ({ step: c.step, ...view(changeKey(c)) })),
      opens: round.members.filter((m) => m.out === "" && m.opened).map((m) => ({ addr: m.addr, ...view(openKey(m)) })),
    },
  };
}

export async function handle(api: Api, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://x");
  const parts = url.pathname.split("/").filter(Boolean);
  const ok = (body: unknown) => send(res, api.corsOrigin, 200, body);
  try {
    if (req.method === "OPTIONS") {
      send(res, api.corsOrigin, 204, null);
      return;
    }
    if (req.method === "POST" && url.pathname === "/relay") {
      const body = parseRelay(await readJson(req));
      if (typeof body === "string") throw new HttpError(400, body);
      const r = await api.relay(body, req.socket.remoteAddress ?? "unknown");
      if (!r.ok) throw new HttpError(r.status, r.error);
      ok({ tx: r.tx });
      return;
    }
    if (req.method !== "GET") throw new HttpError(405, "method not allowed");

    if (url.pathname === "/healthz") return ok({ ok: true, ...api.status() });

    if (parts[0] === "rounds" && parts[1]) {
      const id = roundId(parts[1]);
      if (parts.length === 2) return ok(await roundWithChecks(api, id));
      if (parts[2] === "changes" && parts[3] && parts.length === 4) {
        const round = await api.store.round(id);
        const c = round?.history.find((h) => String(h.step) === parts[3]);
        if (!c) throw new HttpError(404, "no such change");
        const tx = matchChange(await api.store.callsAt(c.height), id, c);
        if (!tx) throw new HttpError(404, "its transaction is not indexed");
        return ok({ change: c, txHash: tx.call.txHash, height: tx.call.height, func: tx.call.msg.func, caller: tx.call.msg.caller, args: tx.call.msg.args });
      }
      if (parts[2] === "hats" && parts[3] && parts.length === 4) {
        if (!/^[0-9a-f]{64}$/.test(parts[3])) throw new HttpError(400, "not a hat hash");
        const hat = await api.store.hat(id, parts[3]);
        if (!hat) throw new HttpError(404, "no such hat");
        return ok({ hash: parts[3], hat: toBase64(hat) });
      }
    }

    if (parts[0] === "wallets" && parts[1] && parts.length === 3) {
      const addr = parts[1];
      if (!isAddress(addr)) throw new HttpError(400, "not a wallet address");
      const rounds = await api.store.roundsOf(addr);
      if (parts[2] === "rounds") {
        return ok(rounds.map(({ round: r, roles }) => ({ id: r.id, title: r.title, occasion: r.occasion, phase: r.phase, host: r.host, roles, exchangeAt: r.exchangeAt })));
      }
      if (parts[2] === "notifications") return ok(notices(addr, rounds.map((r) => r.round), Math.floor(Date.now() / 1000), await api.store.claimedAwards(addr)));
    }
    throw new HttpError(404, "not found");
  } catch (e) {
    if (e instanceof HttpError) send(res, api.corsOrigin, e.status, { error: e.message });
    else {
      console.error(e);
      send(res, api.corsOrigin, 500, { error: "internal error" });
    }
  }
}

export const serve = (api: Api): Server => createServer((req, res) => void handle(api, req, res));
