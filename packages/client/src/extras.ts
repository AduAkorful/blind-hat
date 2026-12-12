// Small pieces the screens need: a calendar file, share text that never names
// a recipient, the pot preview for the setup form, and the redraw-risk line.
import type { RoundView } from "@blind-hat/chain";

// --- Calendar

const icsDate = (unix: number): string => new Date(unix * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const icsText = (s: string): string => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`);

/** Folds a content line at 75 octets, as RFC 5545 asks. */
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/**
 * An .ics file with the round's dates, each a 30-minute event with a reminder
 * a day before. url is the round's page in the app.
 */
export function roundCalendar(r: RoundView, url: string, stamp: number): string {
  const events: [string, number, string][] = [
    ["register-by", r.registerBy, "Register by"],
    ["draw-by", r.drawBy, "Open your card by"],
    ["exchange", r.exchangeAt, "Exchange day"],
  ];
  if (r.revealAt) events.push(["reveal", r.revealAt, "Reveal night"]);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Blind Hat//Round//EN", "CALSCALE:GREGORIAN"];
  for (const [key, at, label] of events) {
    if (!at) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:blindhat-${r.id}-${key}@blindhat`,
      `DTSTAMP:${icsDate(stamp)}`,
      `DTSTART:${icsDate(at)}`,
      `DTEND:${icsDate(at + 1800)}`,
      `SUMMARY:${icsText(`${r.title}: ${label}`)}`,
      `DESCRIPTION:${icsText(`Blind Hat round ${r.id}. ${url}`)}`,
      `URL:${url}`,
      "BEGIN:VALARM",
      "TRIGGER:-P1D",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsText(`${r.title}: ${label} tomorrow`)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// --- Share text

export type ShareKind = "invite" | "joined" | "drawn" | "keepsake" | "detective";

/**
 * Text for sharing. It never names who anyone gives to; it may name the round and the sharer's own news.
 * `giver` is the occasion's word for the person who gives to you, such as "Santa".
 */
export function shareText(kind: ShareKind, r: Pick<RoundView, "title" | "members">, url: string, giver = "secret giver"): string {
  const n = r.members.filter((m) => m.out === "").length;
  switch (kind) {
    case "invite":
      return `Join "${r.title}" on Blind Hat: a gift draw nobody can peek at, not even the host. ${url}`;
    case "joined":
      return `My name is in the hat for "${r.title}". ${n} of us so far, and nobody can peek. ${url}`;
    case "drawn":
      return `The draw for "${r.title}" is done. I know who I'm giving to, and only I do. ${url}`;
    case "keepsake":
      return `My keepsake from "${r.title}" on Blind Hat. ${url}`;
    case "detective":
      return `I guessed my ${giver} in "${r.title}". ${url}`;
  }
}

/** Words to go with a picture of a wallet's tree. It names nobody and no round. */
export const treeShareText = (count: number, url: string): string => `My tree on Blind Hat: ${count} ${count === 1 ? "ornament" : "ornaments"} from gift draws nobody could peek at. ${url}`;

/** Words to go with a picture of an award. */
export const awardShareText = (label: string, url: string): string => `I earned the ${label} award on Blind Hat. ${url}`;

// --- Pots

export interface PotPlan {
  /** Members the host expects, invited or approved. */
  members: number;
  /** ugnot per member. */
  starter: bigint;
  /** Link joiners who may need their request relayed. */
  links: number;
  /** ugnot the gas pot pays per relayed request (the round JSON's relayFee). */
  relayFee: bigint;
  /** ugnot for the Detective pot. */
  detective: bigint;
}

export interface PotPreview {
  /** What the gas pot should hold: a starter per member and a relay per link. */
  gasPot: bigint;
  /** gasPot + detective: what the host sends with Create. */
  total: bigint;
  /** A Detective's share if one, three or everyone guesses right. */
  shares: { winners: number; each: bigint }[];
}

/** The suggested starter amount: 0.5 GNOT, calculated from the measured realm for groups up to 100 (a member's own calls cost about 0.2 GNOT at 30 and 0.35 at 100). */
export const SUGGESTED_STARTER = 500_000n;

/**
 * What the gas pot pays per relayed link request: the realm's relayFee, 60,000
 * ugnot (realms/blindhat/blindhat.gno). A round's JSON carries the live value;
 * this is for the preview before the round exists.
 */
export const RELAY_FEE = 60_000n;

export function potPreview(p: PotPlan): PotPreview {
  const gasPot = BigInt(p.members) * p.starter + BigInt(p.links) * p.relayFee;
  const counts = [...new Set([1, 3, p.members].filter((w) => w >= 1 && w <= p.members))];
  return { gasPot, total: gasPot + p.detective, shares: counts.map((w) => ({ winners: w, each: p.detective / BigInt(w) })) };
}

/** ugnot as "1.25 GNOT". */
export function gnot(u: bigint): string {
  const whole = u / 1_000_000n;
  const frac = String(u % 1_000_000n).padStart(6, "0").replace(/0+$/, "");
  return `${whole}${frac ? `.${frac}` : ""} GNOT`;
}

// --- Redraw risk

/**
 * The chance a round needs no redraw if each member misses "draw by" with
 * chance miss: (1 - miss)^n. These are illustrations; nobody knows miss.
 */
export const noRedrawChance = (n: number, miss: number): number => (1 - miss) ** n;

/** The setup form's line for a group size, at 1% and 2% misses. */
export function redrawRiskLine(n: number): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const a = noRedrawChance(n, 0.01);
  const b = noRedrawChance(n, 0.02);
  const advice = n > 50 ? " Above 50 people, a missed card is likely; a longer draw window and reminders help." : "";
  return `With ${n} people, if each misses opening one time in a hundred, the draw finishes without a redraw ${pct(a)} of the time; at two in a hundred, ${pct(b)}.${advice}`;
}
