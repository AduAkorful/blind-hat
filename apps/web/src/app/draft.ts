// A new hat while the host fills it in: the form's values as typed, the
// defaults, the checks for each step, and the round they become. Pure, so the
// rules are tested without a browser. The realm checks everything again.
import { type RoundView, isAddress } from "@blind-hat/chain";
import { LIMITS, type NewRound, SUGGESTED_STARTER, type Timing } from "@blind-hat/client";

export interface Draft {
  occasion: string;
  /** "" for the occasion's default design. */
  design: string;
  /** "" lets the round seed pick ("Surprise us"). */
  theme: string;
  title: string;
  /** Free text such as "₵200"; it goes at the top of the rules. */
  budget: string;
  rules: string;
  /** Unix seconds. */
  registerBy: number;
  drawBy: number;
  exchangeAt: number;
  /** Kept while reveal night is off, so turning it back on restores it. */
  revealAt: number;
  reveal: boolean;
  /** Wallet addresses as pasted. */
  wallets: string;
  /** Put the host's own wallet in the hat. */
  me: boolean;
  links: number;
  /** GNOT, as typed. */
  starter: string;
  detective: string;
}

export type DraftStep = "round" | "people" | "pots";

/** `at` moved `days` ahead, at `hour`:00 in the reader's time zone. */
export function dayAt(at: number, days: number, hour: number): number {
  const d = new Date(at * 1000);
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

/** A week apart: names in by, open by, exchange day at noon, reveal night in the evening. */
export function defaultDates(now: number): Pick<Draft, "registerBy" | "drawBy" | "exchangeAt" | "revealAt"> {
  return { registerBy: dayAt(now, 7, 18), drawBy: dayAt(now, 14, 18), exchangeAt: dayAt(now, 21, 12), revealAt: dayAt(now, 28, 19) };
}

export type DateKey = "registerBy" | "drawBy" | "exchangeAt" | "revealAt";
export type Dates = Pick<Draft, DateKey>;

/** In order, with the usual hour of each and the choices of days after the one before (the first counts from today). */
export const DATE_STEPS: { key: DateKey; hour: number; days: number[] }[] = [
  { key: "registerBy", hour: 18, days: [1, 2, 3, 5, 7, 14, 21, 30] },
  { key: "drawBy", hour: 18, days: [1, 2, 3, 5, 7, 14] },
  { key: "exchangeAt", hour: 12, days: [1, 2, 3, 5, 7, 14, 21, 30] },
  { key: "revealAt", hour: 19, days: [0, 1, 2, 3, 5, 7, 14] },
];

/** Date `i` when it is `days` after the one before it, and never sooner than the rules allow. */
function dateAfter(d: Dates, i: number, days: number, now: number, lead: number): number {
  const before = i === 0 ? now : d[DATE_STEPS[i - 1]!.key];
  return Math.max(dayAt(before, days, DATE_STEPS[i]!.hour), i === 1 ? before + lead : before);
}

/** The choice of days a date matches, or null for a date picked by hand. */
export function daysOf(d: Dates, key: DateKey, now: number, timing: Pick<Timing, "drawLead">): number | null {
  const i = DATE_STEPS.findIndex((x) => x.key === key);
  return DATE_STEPS[i]!.days.find((n) => dateAfter(d, i, n, now, timing.drawLead) === d[key]) ?? null;
}

/**
 * One date moved, to a number of days or to an exact time, and the others kept
 * in order: later ones keep their distance, a later one picked by hand moves
 * only when it has to, and earlier ones come forward only when they are in the way.
 */
export function moveDate(d: Dates, key: DateKey, to: { days: number } | { at: number }, now: number, timing: Pick<Timing, "drawLead">): Dates {
  const lead = timing.drawLead;
  const i = DATE_STEPS.findIndex((x) => x.key === key);
  const gaps = DATE_STEPS.map((x) => daysOf(d, x.key, now, timing));
  const out: Dates = { registerBy: d.registerBy, drawBy: d.drawBy, exchangeAt: d.exchangeAt, revealAt: d.revealAt };
  out[key] = "at" in to ? to.at : dateAfter(out, i, to.days, now, lead);
  if (i === 3 && out.exchangeAt > out.revealAt) out.exchangeAt = Math.min(dayAt(out.revealAt, 0, 12), out.revealAt);
  if (i >= 2 && out.drawBy > out.exchangeAt) out.drawBy = dayAt(out.exchangeAt, -1, 18);
  if (i >= 1 && out.registerBy > out.drawBy - lead) out.registerBy = Math.min(dayAt(out.drawBy, -1, 18), out.drawBy - lead);
  for (let j = i + 1; j < DATE_STEPS.length; j++) {
    const { key: k, days } = DATE_STEPS[j]!;
    const gap = gaps[j] ?? null;
    if (gap !== null) out[k] = dateAfter(out, j, gap, now, lead);
    else out[k] = Math.max(out[k], dateAfter(out, j, days[0]!, now, lead));
  }
  return out;
}

export function newDraft(now: number, occasion: string): Draft {
  return {
    occasion,
    design: "",
    theme: "",
    title: "",
    budget: "",
    rules: "",
    ...defaultDates(now),
    reveal: true,
    wallets: "",
    me: true,
    links: 0,
    starter: gnotText(SUGGESTED_STARTER),
    detective: "",
  };
}

/** A step the wallet has sent that no block holds yet, and the chain's height when it was. */
export interface SentStep {
  what: "round" | "invitations";
  hash: string;
  height: number;
}

/**
 * A draft kept in the tab, so a reload doesn't lose it. made is the round once
 * Create went through; sent is a step still on its way, so it is looked for
 * rather than sent twice.
 */
export interface SavedDraft {
  draft: Draft;
  made: number | null;
  sent: SentStep | null;
}

function readSent(v: unknown): SentStep | null {
  if (typeof v !== "object" || v === null) return null;
  const { what, hash, height } = v as Record<string, unknown>;
  if ((what !== "round" && what !== "invitations") || typeof hash !== "string" || !hash || !Number.isSafeInteger(height)) return null;
  return { what, hash, height: height as number };
}

/** A saved draft read back, or null unless every field has the shape newDraft gives it. */
export function readSaved(text: string | null): SavedDraft | null {
  if (!text) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null) return null;
  const { draft, made, sent } = v as { draft?: unknown; made?: unknown; sent?: unknown };
  if (made !== null && !(typeof made === "number" && Number.isSafeInteger(made) && made > 0)) return null;
  if (typeof draft !== "object" || draft === null) return null;
  const shape = newDraft(0, "");
  for (const [k, x] of Object.entries(shape)) {
    if (typeof (draft as Record<string, unknown>)[k] !== typeof x) return null;
  }
  const d = draft as Draft;
  if (!Number.isSafeInteger(d.links) || d.links < 0) return null;
  return { draft: d, made, sent: readSent(sent) };
}

/** "0.5" or "1.25" as ugnot; null unless it is a plain amount with at most six decimals. Empty is zero. */
export function parseGnot(text: string): bigint | null {
  const t = text.trim().replace(/\s*GNOT$/i, "");
  if (t === "") return 0n;
  const m = /^(\d{1,12})(?:\.(\d{0,6}))?$/.exec(t) ?? /^()\.(\d{1,6})$/.exec(t);
  if (!m) return null;
  return BigInt(m[1] || "0") * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

/** ugnot as an amount to type: "0.5", "2". */
export function gnotText(u: bigint): string {
  const frac = String(u % 1_000_000n).padStart(6, "0").replace(/0+$/, "");
  return `${u / 1_000_000n}${frac ? `.${frac}` : ""}`;
}

/** The pasted addresses, one each, split on lines, spaces and commas. */
export function walletsOf(text: string): { valid: string[]; bad: string[] } {
  const all = [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
  return { valid: all.filter(isAddress), bad: all.filter((a) => !isAddress(a)) };
}

/** The wallets the round invites: the pasted ones and, when asked, the host. */
export function invitees(d: Draft, host: string | null): string[] {
  const list = walletsOf(d.wallets).valid;
  return d.me && host && !list.includes(host) ? [host, ...list] : list;
}

/** How many people the host is planning for. */
export const peopleOf = (d: Draft, host: string | null): number => invitees(d, host).length + d.links;

const BUDGET = /^Budget: (.*)\n?/;

/** The rules as the realm keeps them: the budget on the first line, when there is one. */
export function rulesOf(d: Pick<Draft, "budget" | "rules">): string {
  const b = d.budget.trim();
  const r = d.rules.trim();
  return b ? `Budget: ${b}${r ? `\n${r}` : ""}` : r;
}

/** The budget line taken back out of a round's rules. */
export function splitRules(rules: string): { budget: string; rules: string } {
  const m = BUDGET.exec(rules);
  return m ? { budget: m[1]!, rules: rules.slice(m[0].length) } : { budget: "", rules };
}

const bytes = (s: string): number => new TextEncoder().encode(s).length;

/** The first date out of order, in the app's voice; null when they all follow on. */
export function datesProblem(d: Pick<Draft, "registerBy" | "drawBy" | "exchangeAt" | "revealAt" | "reveal">, now: number, timing: Pick<Timing, "drawLead">): string | null {
  if (d.registerBy <= now) return "“Names in by” has to be in the future.";
  if (d.drawBy < d.registerBy) return "“Open your card by” comes after “Names in by”.";
  if (d.drawBy - d.registerBy < timing.drawLead) return "Leave at least a day between “Names in by” and “Open your card by”, so everyone has time to open.";
  if (d.exchangeAt < d.drawBy) return "Exchange day comes after “Open your card by”.";
  if (d.reveal && d.revealAt < d.exchangeAt) return "Reveal night comes on or after exchange day.";
  return null;
}

/** What stops the host leaving a step, in the app's voice; null when it is ready. */
export function draftProblem(d: Draft, step: DraftStep, now: number, host: string | null, timing: Pick<Timing, "drawLead">): string | null {
  if (step === "round") {
    if (d.occasion === "") return "Pick an occasion.";
    if (d.title.trim() === "") return "Give the round a name.";
    if (bytes(d.title.trim()) > LIMITS.title) return `The name is too long: at most ${LIMITS.title} characters.`;
    if (bytes(rulesOf(d)) > LIMITS.rules) return "The budget and rules are too long together.";
    return datesProblem(d, now, timing);
  }
  if (step === "people") {
    const w = walletsOf(d.wallets);
    if (w.bad.length) return `${w.bad.length === 1 ? "This isn't a wallet address" : "These aren't wallet addresses"}: ${w.bad.slice(0, 3).join(", ")}${w.bad.length > 3 ? "…" : ""}`;
    if (peopleOf(d, host) < LIMITS.minMembers) return `A round needs at least ${LIMITS.minMembers} people. Add wallets or links.`;
    return null;
  }
  const starter = parseGnot(d.starter);
  const detective = parseGnot(d.detective);
  if (starter === null) return "Write the amount for fees as a number, such as 0.5.";
  if (detective === null) return "Write the Detective prize as a number, such as 3.";
  return null;
}

/** The round the draft becomes. The gas pot pays a starter per invited or approved person and a relay per link. */
export function newRoundOf(d: Draft, gasPot: bigint): NewRound {
  return {
    occasion: d.occasion,
    design: d.design,
    theme: d.theme,
    title: d.title.trim(),
    rules: rulesOf(d),
    registerBy: d.registerBy,
    drawBy: d.drawBy,
    exchangeAt: d.exchangeAt,
    revealAt: d.reveal ? d.revealAt : 0,
    starter: parseGnot(d.starter) ?? 0n,
    gasPot,
    detective: d.reveal ? (parseGnot(d.detective) ?? 0n) : 0n,
  };
}

/**
 * A finished round, to run again: the same name, rules, look, amounts and
 * people (everyone who stayed to the end, and the host if they played), with
 * new dates. A cancelled round never got that far, so its people are everyone
 * who was in or invited.
 */
export function draftFrom(r: RoundView, now: number, me: string = r.host): Draft {
  const stayed = r.members.filter((m) => m.out === "").map((m) => m.addr);
  const people = r.cancelled ? [...new Set([...stayed, ...r.invited.map((i) => i.addr)])] : stayed;
  // Whoever starts the new hat is its host: the old host is a guest again if they played.
  const { budget, rules } = splitRules(r.rules);
  return {
    ...newDraft(now, r.occasion),
    design: r.design,
    theme: r.theme,
    title: r.title,
    budget,
    rules,
    reveal: r.revealAt !== 0,
    wallets: people.filter((a) => a !== me).join("\n"),
    me: people.includes(me),
    starter: gnotText(BigInt(r.starter)),
    detective: "",
  };
}

/** Unix seconds as a `datetime-local` value in the reader's time zone. */
export function toLocalInput(at: number): string {
  const d = new Date(at * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A `datetime-local` value as Unix seconds, or null when it is empty or not a date. */
export function fromLocalInput(v: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

/** A day from now, for a new "open your card by" after a redraw, and never past exchange day. */
export const redrawDefault = (r: Pick<RoundView, "exchangeAt">, now: number): number => Math.min(r.exchangeAt, dayAt(now, 2, 18));
