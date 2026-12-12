// The Blind Hat checking service. It reads the chain and checks public data
// only: it never holds a member's keys, so it cannot see or change any pick.
// Its own wallet only sends Flag, Restore and relayed Request calls, which
// anyone may send.
import { existsSync } from "node:fs";
import { Rpc, type Sender, senderAddress } from "@blind-hat/chain";
import { Checker, type Log } from "./checker.ts";
import { type Config, ConfigError, loadConfig } from "./config.ts";
import { SqliteStore } from "./sqlite.ts";
import type { Store } from "./store.ts";
import { SurrealStore } from "./surreal.ts";
import { Follower } from "./follow.ts";
import { serve } from "./http.ts";
import { relay } from "./relay.ts";
import { CheckWorker } from "./worker.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

let cfg: Config;
try {
  cfg = loadConfig();
} catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  console.error(`config: ${e.message}`);
  process.exit(2);
}

const log: Log = {
  info: (m) => console.log(`${new Date().toISOString()} ${m}`),
  warn: (m) => console.warn(`${new Date().toISOString()} WARN ${m}`),
};

const rpc = new Rpc(cfg.rpc);
// SurrealDB when it is set (a host that wipes its disk), else SQLite on disk.
let store: Store;
try {
  store = cfg.surreal ? await SurrealStore.open(cfg.surreal, cfg.chainId, cfg.realm) : new SqliteStore(cfg.dbPath, cfg.chainId, cfg.realm);
} catch (e) {
  console.error(`database: ${(e as Error).message}`);
  process.exit(1);
}
log.info(cfg.surreal ? `index in SurrealDB at ${new URL(cfg.surreal.url).host}` : `index in SQLite at ${cfg.dbPath}`);
const sender: Sender | null = cfg.checkerKey ? { rpc, chainId: cfg.chainId, key: cfg.checkerKey } : null;
const worker = new CheckWorker();
const checker = new Checker(store, worker, { chainId: cfg.chainId, realm: cfg.realm, sender, log });
const follower = new Follower(rpc, store, cfg.realm, cfg.startHeight, log);
await follower.start();

const server = serve({
  store,
  corsOrigin: cfg.corsOrigin,
  checker: sender ? senderAddress(sender) : null,
  status: () => ({ height: follower.height, tip: follower.tip, queued: checker.queued, checking: worker.busy }),
  relay: (req, ip) =>
    relay({ rpc, store, sender, chainId: cfg.chainId, realm: cfg.realm, perIpHour: cfg.relayPerIpHour, perRoundDay: cfg.relayPerRoundDay }, req, ip),
});
server.listen(cfg.port, () =>
  log.info(`checking ${cfg.realm} on ${cfg.chainId} (${cfg.rpc}) from block ${follower.height + 1}; listening on ${cfg.port}; ${sender ? `flags from ${senderAddress(sender)}` : "no CHECKER_KEY: checks only"}`),
);

let stopping = false;
let timer: NodeJS.Timeout | undefined;

async function loop(): Promise<void> {
  if (stopping) return;
  try {
    const refreshed = await follower.tick();
    // Checks run while the follower reads on; a long check does not hold up new blocks.
    if (refreshed.length > 0) void checker.schedule(refreshed);
  } catch (e) {
    log.warn(`follow: ${(e as Error).message}`);
  }
  if (!stopping) timer = setTimeout(loop, follower.caughtUp ? cfg.pollMs : 0);
}
void loop();

async function stop(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info(`${signal}: stopping`);
  clearTimeout(timer);
  server.close();
  await worker.stop();
  await store.close();
  process.exit(0);
}
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));
