// A wallet's in-app notifications, worked out from the rounds it is part of.
// Everything here is public chain data, so reading it needs no signature, and
// nothing new is stored: the same rounds give the same list.
import type { RoundView } from "@blind-hat/chain";

export type NoticeKind =
  | "invited"
  | "approved"
  | "declined"
  | "asked-to-leave"
  | "register-again"
  | "mix-owed"
  | "started"
  | "open-now"
  | "draw-soon"
  | "redraw"
  | "exchange-day"
  | "reveal-night"
  | "prize"
  | "flag-upheld"
  | "cancelled"
  | "award";

export interface Notice {
  /** Stable across reads, so the app can mark notices as seen. */
  id: string;
  round: number;
  kind: NoticeKind;
  /** Unix seconds: when it became true. */
  time: number;
  /** Where the app should open, under the round. */
  path: string;
  /** Something to do, as opposed to news. */
  action: boolean;
}

const DAY = 24 * 3600;

/** The notices for one wallet in one round, newest first. */
export function roundNotices(addr: string, r: RoundView, now: number): Notice[] {
  const out: Notice[] = [];
  const add = (kind: NoticeKind, time: number, action: boolean, extra = "", path = `rounds/${r.id}`) =>
    out.push({ id: `${r.id}:${kind}${extra ? `:${extra}` : ""}`, round: r.id, kind, time, path, action });

  const me = r.members.find((m) => m.addr === addr);
  const inRound = me !== undefined && me.out === "";

  if (r.cancelled) {
    if (me || addr === r.host) add("cancelled", r.lastChange || r.createdAt, false);
    return sort(out);
  }

  const invite = r.invited.find((i) => i.addr === addr);
  if (invite && !me && r.startedAt === 0 && now <= r.registerBy) add("invited", r.createdAt, true, "", `rounds/${r.id}/join`);
  const req = r.requests.find((q) => q.addr === addr);
  if (req?.status === "approved") add("approved", req.at, !me && r.startedAt === 0, "", `rounds/${r.id}/join`);
  if (req?.status === "declined") add("declined", req.at, false);

  for (const f of r.flags) if (me || addr === r.host) add("flag-upheld", f.time, false, `${f.offender}:${f.time}`);

  if (!inRound) return sort(out);

  if (me.asked) add("asked-to-leave", r.lastChange, true, String(r.step), `rounds/${r.id}/leave`);
  // A wind-back takes out the cards of everyone who registered after the point it goes back to.
  if (r.startedAt === 0 && me.joinPos < 0) add("register-again", r.lastChange, true, String(r.step), `rounds/${r.id}/join`);
  if (me.owesMix) add("mix-owed", r.lastChange, true, `${r.redraws}`, `rounds/${r.id}/mix`);
  if (r.redraws > 0 && r.startedAt === 0) add("redraw", r.lastChange, false, String(r.redraws));

  if (r.startedAt !== 0) {
    add("started", r.startedAt, false, String(r.redraws));
    if (!me.opened && r.roundSeed === "") {
      add("open-now", r.startedAt, true, String(r.redraws), `rounds/${r.id}/open`);
      if (r.drawBy - now <= DAY && now < r.drawBy) add("draw-soon", r.drawBy - DAY, true, String(r.redraws), `rounds/${r.id}/open`);
    }
    // Guesses run from exchange day until reveal night; reveals from reveal night on.
    const guessing = r.revealAt !== 0 && now < r.revealAt;
    if (r.roundSeed !== "" && now >= r.exchangeAt) add("exchange-day", r.exchangeAt, guessing && me.guess === "", "", `rounds/${r.id}/guess`);
    if (r.revealAt !== 0 && now >= r.revealAt) add("reveal-night", r.revealAt, me.card < 0, "", `rounds/${r.id}/reveal`);
    // The first claim fixes the winners, so until then a Detective is found from the reveals.
    const won = r.prizeFixed ? r.winners.includes(addr) && r.share > 0 : r.detectivePot > 0 && isDetective(r, addr);
    if (won && !me.claimed) add("prize", r.revealAt, true, "", `rounds/${r.id}/prize`);
  }
  return sort(out);
}

/** The realm's launch awards ask for rounds of at least this many members. */
const MIN_AWARD_GROUP = 6;

/**
 * The launch awards a wallet can claim, from the rounds it is part of:
 * "first-round" once it holds a keepsake, "host" for a finished round it
 * hosted, "detective" for naming its Santa; the last two in rounds of at
 * least six. held lists the award keys it holds already. "watchdog" and
 * "spark" come from the wallet's record, which the app reads from the realm.
 */
export function awardNotices(addr: string, rounds: RoundView[], held: ReadonlySet<string>): Notice[] {
  const out: Notice[] = [];
  const add = (key: string, r: RoundView, time: number, perRound: boolean) => {
    if (held.has(key) || out.some((n) => n.id.startsWith(`award:${key}`))) return;
    out.push({ id: `award:${key}${perRound ? `:${r.id}` : ""}`, round: r.id, kind: "award", time, path: `awards/${key}${perRound ? `/${r.id}` : ""}`, action: true });
  };
  for (const r of [...rounds].sort((a, b) => a.id - b.id)) {
    if (r.cancelled) continue;
    const active = r.members.filter((m) => m.out === "");
    const me = active.find((m) => m.addr === addr);
    if (me?.keepsake) add("first-round", r, me.keptAt, false);
    if (active.length < MIN_AWARD_GROUP) continue;
    if (r.host === addr && active.some((m) => m.keepsake !== "")) add("host", r, r.exchangeAt, true);
    if (isDetective(r, addr)) add("detective", r, r.revealAt, true);
  }
  return out;
}

/**
 * Whether addr named their Santa, as the realm decides it: their Santa holds
 * the card before theirs, and both have revealed.
 */
export function isDetective(r: RoundView, addr: string): boolean {
  const active = r.members.filter((m) => m.out === "");
  const me = active.find((m) => m.addr === addr);
  if (!me || me.card < 0 || me.guess === "") return false;
  const santa = active.find((m) => m.card === (me.card - 1 + active.length) % active.length);
  return santa?.addr === me.guess;
}

const sort = (ns: Notice[]): Notice[] => ns.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id));

/** The notices for a wallet across its rounds, newest first. held lists the award keys it holds. */
export function notices(addr: string, rounds: RoundView[], now: number, held: ReadonlySet<string> = new Set()): Notice[] {
  return sort([...rounds.flatMap((r) => roundNotices(addr, r, now)), ...awardNotices(addr, rounds, held)]);
}
