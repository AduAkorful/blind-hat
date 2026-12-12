// Settings come from the environment, or from a .env file beside the process
// (gitignored; .env.example lists the names).
import { NETWORKS, TEST1, isAddress, keyFromHex, realmPath } from "@blind-hat/chain";

export interface Config {
  network: string;
  rpc: string;
  chainId: string;
  realm: string;
  /** The first block to read: the realm's upload height on a real network. */
  startHeight: number;
  /** The service's own key, for Flag, Restore and relayed Request calls. Without one it only checks. */
  checkerKey: Uint8Array | null;
  /** SQLite file on a local disk, used when no SurrealDB is set. */
  dbPath: string;
  /** SurrealDB, when SURREAL_URL is set: the index then lives off the host's disk. */
  surreal: SurrealSettings | null;
  port: number;
  /** The app's origin, for CORS. */
  corsOrigin: string;
  pollMs: number;
  /** Relayed link requests allowed per IP address per hour, and per round per day. */
  relayPerIpHour: number;
  relayPerRoundDay: number;
}

export interface SurrealSettings {
  url: string;
  namespace: string;
  database: string;
  username: string;
  password: string;
}

export class ConfigError extends Error {}

const int = (env: NodeJS.ProcessEnv, name: string, fallback: number, min = 0): number => {
  const v = env[name];
  if (v === undefined || v === "") return fallback;
  if (!/^\d+$/.test(v) || Number(v) < min) throw new ConfigError(`${name} must be a whole number of at least ${min}`);
  return Number(v);
};

/** The SurrealDB settings, all or none: a half-set connection would fall back to a disk quietly. */
function surrealFrom(env: NodeJS.ProcessEnv): SurrealSettings | null {
  const names = ["SURREAL_URL", "SURREAL_NS", "SURREAL_DB", "SURREAL_USER", "SURREAL_PASS"] as const;
  const set = names.filter((n) => env[n]);
  if (set.length === 0) return null;
  const missing = names.filter((n) => !env[n]);
  if (missing.length) throw new ConfigError(`${missing.join(", ")} must be set along with ${set.join(", ")}`);
  if (!/^(wss?|https?):\/\//.test(env.SURREAL_URL!)) throw new ConfigError("SURREAL_URL must start with wss://, ws://, https:// or http://");
  return { url: env.SURREAL_URL!, namespace: env.SURREAL_NS!, database: env.SURREAL_DB!, username: env.SURREAL_USER!, password: env.SURREAL_PASS! };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const network = env.NETWORK || "local";
  const net = NETWORKS[network];
  if (!net) throw new ConfigError(`NETWORK must be one of ${Object.keys(NETWORKS).join(", ")}`);
  const realm = env.REALM_PATH || (network === "local" ? realmPath(TEST1) : "");
  if (!realm) throw new ConfigError(`REALM_PATH is needed on ${network}`);
  const publisher = /^gno\.land\/r\/([^/]+)\//.exec(realm)?.[1];
  if (!publisher || !isAddress(publisher)) throw new ConfigError(`REALM_PATH is not a realm path: ${realm}`);
  let checkerKey: Uint8Array | null = null;
  if (env.CHECKER_KEY) {
    try {
      checkerKey = keyFromHex(env.CHECKER_KEY);
    } catch {
      throw new ConfigError("CHECKER_KEY must be a 32-byte hex secp256k1 key");
    }
  }
  return {
    network,
    rpc: env.RPC_URL || net.rpc,
    chainId: env.CHAIN_ID || net.chainId,
    realm,
    startHeight: int(env, "START_HEIGHT", 1, 1),
    checkerKey,
    dbPath: env.DB_PATH || "blindhat.db",
    surreal: surrealFrom(env),
    port: int(env, "PORT", 8787),
    corsOrigin: env.CORS_ORIGIN || "*",
    pollMs: int(env, "POLL_MS", 2000, 100),
    relayPerIpHour: int(env, "RELAY_PER_IP_HOUR", 5),
    relayPerRoundDay: int(env, "RELAY_PER_ROUND_DAY", 100),
  };
}
