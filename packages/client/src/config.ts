// Where the app talks to: the network, its RPC node, the realm and, when there
// is one, the checking service. The app must work without the service, so its
// URL is optional.
import { NETWORKS, TEST1, realmPath } from "@blind-hat/chain";

export interface Config {
  network: string;
  rpc: string;
  chainId: string;
  /** The realm's package path, such as gno.land/r/<publisher>/blindhat/v1. */
  realm: string;
  /** The checking service's base URL, or null to read everything from the chain. */
  backend: string | null;
  /** The realm's waiting times, for the pre-checks. */
  timing: Timing;
}

/** The realm's waiting times in seconds (realms/blindhat). Only a test copy of the realm changes them. */
export interface Timing {
  /** How long the hat must stay unchanged before Start. */
  checkWindow: number;
  /** How far "draw by" must be after Start. */
  drawLead: number;
  /** Prizes open this long after reveal night... */
  prizeAfter: number;
  /** ...and stay open this long. */
  prizeWindow: number;
}

export const REALM_TIMING: Timing = { checkWindow: 30 * 60, drawLead: 24 * 3600, prizeAfter: 7 * 24 * 3600, prizeWindow: 7 * 24 * 3600 };

export interface ConfigInput {
  network?: string;
  rpc?: string;
  chainId?: string;
  realm?: string;
  /** Used for the realm path when realm is not given. */
  publisher?: string;
  backend?: string;
  timing?: Partial<Timing>;
}

const PKG = /^gno\.land\/r\/[a-z0-9_./-]+$/;

/**
 * Fills a configuration from defaults: the network's RPC node and chain id from
 * NETWORKS, and on the local chain the realm under gnodev's test1 address.
 * Another network needs a realm or a publisher, since nothing is deployed by
 * default.
 */
export function makeConfig(input: ConfigInput = {}): Config {
  const network = input.network || "local";
  const known = NETWORKS[network];
  const rpc = input.rpc || known?.rpc;
  const chainId = input.chainId || known?.chainId;
  if (!rpc || !chainId) throw new Error(`Unknown network "${network}": give its RPC URL and chain id.`);
  const realm = input.realm || (input.publisher ? realmPath(input.publisher) : network === "local" ? realmPath(TEST1) : "");
  if (!PKG.test(realm)) throw new Error(`No realm for network "${network}": give its path or its publisher.`);
  const backend = input.backend ? input.backend.replace(/\/$/, "") : null;
  return { network, rpc: rpc.replace(/\/$/, ""), chainId, realm, backend, timing: { ...REALM_TIMING, ...input.timing } };
}

/**
 * Waiting times as "checkWindow=0,drawLead=0", in seconds, for a test copy of
 * the realm that cuts them. Unknown names and bad numbers are left out.
 */
export function timingFrom(text: string | undefined): Partial<Timing> {
  const out: Partial<Timing> = {};
  for (const part of (text ?? "").split(",")) {
    const [k, v] = part.split("=").map((x) => x.trim());
    if (k && k in REALM_TIMING && v && /^\d+$/.test(v)) out[k as keyof Timing] = Number(v);
  }
  return out;
}

/** The configuration from Vite's environment (VITE_NETWORK, VITE_RPC_URL, VITE_CHAIN_ID, VITE_REALM, VITE_PUBLISHER, VITE_BACKEND_URL, VITE_TIMING). */
export function configFromEnv(env: Record<string, string | undefined>): Config {
  return makeConfig({
    timing: timingFrom(env.VITE_TIMING),
    network: env.VITE_NETWORK,
    rpc: env.VITE_RPC_URL,
    chainId: env.VITE_CHAIN_ID,
    realm: env.VITE_REALM,
    publisher: env.VITE_PUBLISHER,
    backend: env.VITE_BACKEND_URL,
  });
}
