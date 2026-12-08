// Where a person stands in a round, worked out from the round as the chain
// shows it. One pure function, so every screen choice is tested without a
// browser. The realm decides everything; this only picks what to show.
import type { MemberView, RoundView } from "@blind-hat/chain";
import type { RoundChecks } from "@blind-hat/client";
import type { Seat } from "../ui/parts/DealtTable.tsx";

/** Why a member's card left the round, in the realm's words. */
export type OutReason = "left" | "removed" | "absent" | "cheated";

export type Stage =
  | { kind: "cancelled" }
  /** No wallet in this visit: the invitation, with "Join the draw". */
  | { kind: "invitation" }
  /** A link joiner: the link is open, so they can ask to join. */
  | { kind: "ask" }
  /** A link that is used, or not part of this round. */
  | { kind: "link-used" }
  /** Asked to join; the host has not answered. */
  | { kind: "requested" }
  | { kind: "declined" }
  /** This wallet has no invitation to this round. */
  | { kind: "not-invited" }
  /** Invited, but names closed or the draw started without them. */
  | { kind: "closed" }
  /** Invited and not in yet: name, signing, shuffle, code. */
  | { kind: "join" }
  | { kind: "out"; why: OutReason }
  /** The host took them out after their card went in; one signature takes it out. */
  | { kind: "asked-to-leave" }
  /** Their card was wound back; they shuffle in once more. */
  | { kind: "again"; why: "wind-back" | "redraw" }
  /** They owe a mix after a redraw. */
  | { kind: "mix" }
  /** In the hat, before the draw. */
  | { kind: "waiting" }
  /** The draw has begun and their card is not open yet. */
  | { kind: "open" }
  /** Opened; waiting for the others. */
  | { kind: "opened" }
  /** Everyone opened: their person, then exchange day and reveal night. */
  | { kind: "drawn"; phase: DrawnPhase }
  /** The host, with no card of their own in the round. */
  | { kind: "host" };

export interface StageInput {
  round: RoundView;
  /** The connected wallet, or null when none is connected in this visit. */
  me: string | null;
  /** The public half of the invitation link in the address, as hex, or null. */
  link: string | null;
  /** Unix seconds. */
  now: number;
}

export const memberOf = (r: RoundView, who: string | null): MemberView | undefined => (who ? r.members.find((m) => m.addr === who) : undefined);

export const activeOf = (r: RoundView): MemberView[] => r.members.filter((m) => m.out === "");

const OUT_REASONS: readonly string[] = ["left", "removed", "absent", "cheated"];

/** A redraw is under way while some member still owes the mix it asked for. */
export const inRedraw = (r: RoundView): boolean => r.redraws > 0 && r.startedAt === 0 && r.members.some((m) => m.out === "" && m.owesMix);

export function stageOf({ round: r, me, link, now }: StageInput): Stage {
  if (r.cancelled) return { kind: "cancelled" };
  const linkStage = (): Stage => {
    const l = r.links.find((x) => x.key === link);
    return l?.state === "open" && r.startedAt === 0 && now <= r.registerBy ? { kind: "ask" } : { kind: "link-used" };
  };
  if (!me) return link ? linkStage() : { kind: "invitation" };

  const m = memberOf(r, me);
  if (m && m.out !== "") return { kind: "out", why: (OUT_REASONS.includes(m.out) ? m.out : "removed") as OutReason };
  if (m) {
    if (r.startedAt === 0) {
      if (m.asked) return { kind: "asked-to-leave" };
      if (m.joinPos < 0) return { kind: "again", why: inRedraw(r) ? "redraw" : "wind-back" };
      if (m.owesMix) return { kind: "mix" };
      return { kind: "waiting" };
    }
    if (r.roundSeed === "") return m.opened ? { kind: "opened" } : { kind: "open" };
    return { kind: "drawn", phase: drawnPhase(r, m, now) };
  }

  const req = r.requests.find((q) => q.addr === me);
  if (req?.status === "pending") return { kind: "requested" };
  if (req?.status === "declined") return { kind: "declined" };
  if (r.invited.some((i) => i.addr === me)) return r.startedAt !== 0 || now > r.registerBy ? { kind: "closed" } : { kind: "join" };
  if (link) return linkStage();
  if (r.host === me) return { kind: "host" };
  return { kind: "not-invited" };
}

/** A wallet address shortened for the screen. Code and links always carry it whole. */
export const shortAddress = (a: string): string => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** The name a person goes by in this round: their card's name, else their address, shortened. */
export const nameOf = (r: RoundView, addr: string): string => memberOf(r, addr)?.name || shortAddress(addr);

/**
 * The waiting room's place cards: members whose card is in (sealed once
 * checked, glowing while the check runs), then invited people and members
 * whose card was wound back, who are not in yet.
 */
export function seatsOf(r: RoundView, me: string | null, now: number, checks: RoundChecks | null, checkWindow: number): Seat[] {
  const status = new Map((checks?.checks.changes ?? []).map((c) => [c.step, c.status]));
  const seat = (m: MemberView): Seat => {
    if (m.joinPos < 0) return { key: m.addr, name: m.name || shortAddress(m.addr), state: "invited", you: m.addr === me };
    const last = [...r.live].reverse().find((c) => c.who === m.addr);
    const st = last ? status.get(last.step) : undefined;
    const checking = last !== undefined && (st ? st !== "ok" : now - last.time < checkWindow);
    return { key: m.addr, name: m.name || shortAddress(m.addr), state: checking ? "checking" : "sealed", you: m.addr === me };
  };
  const members = activeOf(r);
  const inHat = members.filter((m) => m.joinPos >= 0).map(seat);
  const notIn = [
    ...members.filter((m) => m.joinPos < 0).map(seat),
    ...r.invited.filter((i) => !r.members.some((m) => m.addr === i.addr)).map((i): Seat => ({ key: i.addr, name: r.requests.find((q) => q.addr === i.addr)?.name || shortAddress(i.addr), state: "invited", you: i.addr === me })),
  ];
  return [...inHat, ...notIn];
}

/** What took the hat back most recently, for the notice above a screen. */
export type HatEvent = { kind: "cheat"; who: string } | { kind: "left"; who: string | null } | { kind: "redraw"; absent: string[] };

/**
 * The latest thing that took cards out of the hat before the draw. A flag that
 * no live change came after is the newest; otherwise someone left or was taken
 * out. Named when it is clear who.
 */
export function hatEvent(r: RoundView): HatEvent | null {
  if (r.startedAt !== 0) return null;
  if (inRedraw(r)) return { kind: "redraw", absent: r.members.filter((m) => m.out === "absent").map((m) => m.name || shortAddress(m.addr)) };
  const flag = r.flags.at(-1);
  const lastLive = r.live.at(-1)?.time ?? 0;
  if (flag && flag.time >= lastLive) return { kind: "cheat", who: nameOf(r, flag.offender) };
  const gone = r.members.filter((m) => m.out === "left" || m.out === "removed");
  if (r.members.some((m) => m.out === "" && m.joinPos < 0) && gone.length > 0) return { kind: "left", who: gone.length === 1 ? nameOf(r, gone[0]!.addr) : null };
  return null;
}

/**
 * After the draw, by the round's dates:
 * - person: before exchange day, the sealed card and the name behind it;
 * - guess: from exchange day until reveal night, guess your giver or just keep the ornament;
 * - keep: from exchange day in a round with no reveal night;
 * - reveal: reveal night, this card not shown yet;
 * - night: reveal night, this card shown.
 */
export type DrawnPhase = "person" | "guess" | "keep" | "reveal" | "night";

export function drawnPhase(r: RoundView, m: MemberView, now: number): DrawnPhase {
  if (now < r.exchangeAt) return "person";
  if (r.revealAt === 0) return "keep";
  if (now < r.revealAt) return "guess";
  return m.card < 0 ? "reveal" : "night";
}

/**
 * The circle in card order: the owner of card k gives to the owner of card k + 1,
 * and the last gives to the first. A card nobody has revealed yet is null.
 */
export function circleOf(r: RoundView): (MemberView | null)[] {
  const act = activeOf(r);
  const out: (MemberView | null)[] = act.map(() => null);
  for (const m of act) if (m.card >= 0 && m.card < out.length) out[m.card] = m;
  return out;
}

/** Who gave to addr and whom addr gave to, as the reveals show them; null while that card is not revealed. */
export function pairOf(r: RoundView, addr: string): { santa: MemberView | null; to: MemberView | null } {
  const m = memberOf(r, addr);
  const c = circleOf(r);
  if (!m || m.card < 0 || c.length === 0) return { santa: null, to: null };
  return { santa: c[(m.card - 1 + c.length) % c.length] ?? null, to: c[(m.card + 1) % c.length] ?? null };
}

/** Reveals and guesses so far, among the members still in. */
export function revealsOf(r: RoundView): { revealed: number; guessed: number; total: number } {
  const act = activeOf(r);
  return { revealed: act.filter((m) => m.card >= 0).length, guessed: act.filter((m) => m.guess !== "").length, total: act.length };
}

/** Opens so far, and the names still to open. */
export function opensOf(r: RoundView): { opened: number; total: number; waitingFor: string[] } {
  const act = activeOf(r);
  const waiting = act.filter((m) => !m.opened);
  return { opened: act.length - waiting.length, total: act.length, waitingFor: waiting.map((m) => m.name || shortAddress(m.addr)) };
}
