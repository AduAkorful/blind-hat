import { NETWORKS, TEST1, isAddress, realmPath } from "@blind-hat/chain";

export const USAGE = `usage: blindhat-check <round id> [options]

Re-checks every proof in a Blind Hat round from the public record: each
registration, mix and leave in the current hat and, after the start, each
member's Open. Sends nothing and holds no key.

options:
  --network local|onyx|mainnet   which chain (default: local)
  --rpc URL              an RPC endpoint, in place of the network's
  --chain-id ID          the chain id, in place of the network's
  --realm PATH           the realm's package path (default on local: gnodev's test1 deployment)
  --evidence DIR         where to write a failing change's bytes (default: blindhat-evidence-<round>)
  --json                 print one JSON report instead of lines
  -h, --help             show this

exit codes: 0 every check passed, 1 a check failed, 2 a usage or network error,
or a change could not be checked.`;

export interface Options {
  round: number;
  network: string;
  rpc: string;
  chainId: string;
  realm: string;
  evidence: string;
  json: boolean;
}

export class UsageError extends Error {}

/** Parses the command line. Returns null for --help. */
export function parseArgs(argv: string[]): Options | null {
  let round: number | undefined;
  let network = "local";
  let rpc: string | undefined;
  let chainId: string | undefined;
  let realm: string | undefined;
  let evidence: string | undefined;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new UsageError(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case "-h":
      case "--help":
        return null;
      case "--network":
        network = value();
        break;
      case "--rpc":
        rpc = value();
        break;
      case "--chain-id":
        chainId = value();
        break;
      case "--realm":
        realm = value();
        break;
      case "--evidence":
        evidence = value();
        break;
      case "--json":
        json = true;
        break;
      default:
        if (a.startsWith("-")) throw new UsageError(`unknown option ${a}`);
        if (round !== undefined) throw new UsageError("give one round id");
        if (!/^[1-9]\d*$/.test(a) || !Number.isSafeInteger(Number(a))) throw new UsageError(`not a round id: ${a}`);
        round = Number(a);
    }
  }
  if (round === undefined) throw new UsageError("give a round id");
  const net = NETWORKS[network];
  if (!net) throw new UsageError(`unknown network ${network}; use ${Object.keys(NETWORKS).join(" or ")}`);
  if (realm === undefined) {
    if (network !== "local") throw new UsageError(`give --realm for ${network}`);
    realm = realmPath(TEST1);
  }
  const parts = /^gno\.land\/r\/([^/]+)\//.exec(realm);
  if (!parts || !isAddress(parts[1]!)) throw new UsageError(`not a realm path: ${realm}`);
  if (rpc !== undefined && !/^https?:\/\//.test(rpc)) throw new UsageError(`not an http(s) address: ${rpc}`);
  return {
    round,
    network,
    rpc: rpc ?? net.rpc,
    chainId: chainId ?? net.chainId,
    realm,
    evidence: evidence ?? `blindhat-evidence-${round}`,
    json,
  };
}
