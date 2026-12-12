// Notices in the app's voice. The client works out what is true (`notices`);
// this says it in words, says where it leads, and tracks which the person has seen.
// Only public chain data goes into a notice, so one may be shown on a lock screen.
import type { Notice, NoticeKind } from "@blind-hat/client";
import { occasionWords } from "../ui/words.ts";

/** What a notice needs to know about its round to speak well. */
export interface RoundInfo {
  title: string;
  occasion: string;
}

export interface NoticeWords {
  /** One sentence, without the round's name. */
  text: string;
  /** The button's word; null for news with nothing to do. */
  action: string | null;
}

const sentence = (key: string): string => {
  const w = key.replace(/-/g, " ");
  return w ? w[0]!.toUpperCase() + w.slice(1) : w;
};

/** The award key in an award notice's id: "award:detective:4" is "detective". */
export const awardKeyOf = (n: Pick<Notice, "id">): string => n.id.split(":")[1] ?? "";

export function noticeWords(n: Notice, info: RoundInfo | null): NoticeWords {
  const giver = occasionWords(info?.occasion ?? "").giver;
  const by: Record<Exclude<NoticeKind, "award">, [string, string | null]> = {
    invited: ["You're invited to shuffle your card into the hat.", "Join"],
    approved: ["The host let you in. Shuffle your card in.", "Join"],
    declined: ["The host declined your request to join.", null],
    "asked-to-leave": ["The host asked you to step out. It takes one signature.", "See"],
    "register-again": ["A card came out of the hat, and yours with it. Shuffle it in again.", "Shuffle"],
    "mix-owed": ["The hat is being drawn again. Shuffle it once more.", "Shuffle"],
    started: ["The draw has begun.", null],
    "open-now": ["Open your card to learn who you give to.", "Open"],
    "draw-soon": ["Less than a day left to open your card.", "Open"],
    redraw: ["The hat is being drawn again, with new dates.", null],
    "exchange-day": ["It's exchange day.", n.action ? "Guess" : null],
    "reveal-night": [n.action ? "Reveal night: show your card." : "Reveal night has come.", n.action ? "Reveal" : null],
    prize: [`You named your ${giver}. Your prize is ready to claim.`, "Claim"],
    "flag-upheld": ["A check caught a fault and a card was taken out of the hat.", null],
    cancelled: ["The host cancelled this hat.", null],
  };
  if (n.kind === "award") return { text: `The ${sentence(awardKeyOf(n))} award is ready to claim.`, action: "Claim" };
  const [text, action] = by[n.kind];
  return { text, action: n.action ? action : null };
}

/** Where a notice leads: awards to the profile, everything else to its round. */
export function noticePath(n: Notice): string {
  return n.kind === "award" ? "/me" : `/r/${n.round}`;
}

const DAY = 86_400;

/** "today", "yesterday", the weekday for this week, else the date. */
export function whenWords(time: number, now: number, locale?: string): string {
  const startOfDay = (t: number) => {
    const d = new Date(t * 1000);
    return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000);
  };
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  const d = new Date(time * 1000);
  if (days < 7) return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d);
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(d);
}

/** News older than this is left out of the list; something still asked of you stays until it is done. */
const NEWS_DAYS = 30;

/** The notices worth showing at `now`: everything that asks something, and recent news. */
export const current = (ns: readonly Notice[], now: number): Notice[] => ns.filter((n) => n.action || now - n.time < NEWS_DAYS * DAY);

/** The notices not seen yet. */
export const unseen = (ns: readonly Notice[], seen: ReadonlySet<string>): Notice[] => ns.filter((n) => !seen.has(n.id));

/**
 * The notices worth a browser notification now: ones that ask something of the
 * person and have not been shown or seen. `announced` holds those already shown.
 */
export const toAnnounce = (ns: readonly Notice[], seen: ReadonlySet<string>, announced: ReadonlySet<string>): Notice[] => ns.filter((n) => n.action && !seen.has(n.id) && !announced.has(n.id));

/** The ids kept as seen: only ones still in the list, so the stored set cannot grow without end. */
export const keepSeen = (ns: readonly Notice[], seen: ReadonlySet<string>): string[] => ns.filter((n) => seen.has(n.id)).map((n) => n.id);
