// What a wallet sees when it comes back: its tree of ornaments, the awards it
// can claim and the groups it keeps playing with. All of it is worked out from
// rounds as the chain shows them, so nothing is stored and nothing is signed.
import type { MemberView, RoundView, WalletView } from "@blind-hat/chain";
import { awardNotices } from "./notify.ts";

export interface TreeOrnament {
  round: number;
  /** The keepsake's token id, "<round>-<place>". */
  token: string;
  name: string;
  /** Unix seconds: when it was made. */
  at: number;
  /** The year of the round's exchange day, which is the year the tree hangs it in. */
  year: number;
}

const yearOf = (unix: number): number => new Date(unix * 1000).getUTCFullYear();

const activeOf = (r: RoundView): MemberView[] => r.members.filter((m) => m.out === "");

/** The ornaments a wallet holds from these rounds, oldest first. */
export function treeOf(addr: string, rounds: readonly RoundView[]): TreeOrnament[] {
  const out: TreeOrnament[] = [];
  for (const r of rounds) {
    const m = r.members.find((x) => x.addr === addr);
    if (!m || m.keepsake === "") continue;
    out.push({ round: r.id, token: m.keepsake, name: m.keptName || m.name, at: m.keptAt, year: yearOf(r.exchangeAt) });
  }
  return out.sort((a, b) => a.round - b.round);
}

export interface Claimable {
  key: string;
  /** The round the realm checks the claim against; 0 for awards that need none. */
  round: number;
}

/** Awards that need a round to be named in the claim. */
const PER_ROUND: ReadonlySet<string> = new Set(["detective", "host"]);

/**
 * The awards a wallet can claim now: the realm's own list (first round,
 * watchdog, spark) and the two it can only judge with a round named
 * (detective, host). The realm checks each claim again.
 */
export function claimable(addr: string, rounds: readonly RoundView[], wallet: Pick<WalletView, "awards" | "claimable">): Claimable[] {
  const held = new Set(wallet.awards.map((a) => a.key));
  const out: Claimable[] = [];
  const add = (key: string, round: number) => {
    if (held.has(key) || out.some((c) => c.key === key)) return;
    out.push({ key, round });
  };
  for (const key of wallet.claimable) add(key, 0);
  for (const n of awardNotices(addr, [...rounds], held)) {
    const key = n.path.split("/")[1] ?? "";
    if (key) add(key, PER_ROUND.has(key) ? n.round : 0);
  }
  return out;
}

/** The smallest group a draw can have, and so the fewest people two rounds must share to count as one group. */
export const MIN_SHARED = 4;

/**
 * The rounds that were played by the same people as `round`: at least four of
 * them and at least half of the larger round, among rounds that were not cancelled. Newest first, `round` included.
 */
export function groupOf(round: RoundView, rounds: readonly RoundView[]): RoundView[] {
  const base = new Set(activeOf(round).map((m) => m.addr));
  const same = rounds.filter((r) => {
    if (r.id === round.id) return true;
    if (r.cancelled) return false;
    const people = activeOf(r);
    const shared = people.filter((m) => base.has(m.addr)).length;
    return shared >= MIN_SHARED && shared * 2 >= Math.max(people.length, base.size);
  });
  if (!same.some((r) => r.id === round.id)) same.push(round);
  return same.sort((a, b) => b.id - a.id);
}
