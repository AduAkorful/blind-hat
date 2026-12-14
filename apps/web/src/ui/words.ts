// The words people see. The client keeps plain sentences for logs and tests;
// this file turns them into the app's voice: second person, short, what
// happened and what to do next, never an apology.
import { Problem, gnot } from "@blind-hat/client";

/** One hundredth of a GNOT, in ugnot. */
const CENT = 10_000n;

/** An amount that is only a share worked out so far: whole cents as they are, anything finer as "about" the cents below it. */
export const aboutGnot = (ugnot: bigint): string => (ugnot % CENT === 0n ? gnot(ugnot) : `about ${gnot(ugnot - (ugnot % CENT))}`);

export interface OccasionWords {
  /** The person who gives to you, inside a sentence: "your Santa". */
  giver: string;
  /** The same at the start of a line: "Your Santa". */
  yourGiver: string;
}

/**
 * An occasion brings its words and nothing else. Secret Santa says "Santa";
 * any other occasion, including one added after deployment, says "secret giver".
 */
export function occasionWords(key: string): OccasionWords {
  const giver = key === "secret-santa" ? "Santa" : "secret giver";
  return { giver, yourGiver: `Your ${giver}` };
}

/** The round's four dates, as the screens label them. */
export const DATE_LABELS = {
  registerBy: "Names in by",
  drawBy: "Open your card by",
  exchangeAt: "Exchange day",
  revealAt: "Reveal night",
} as const;

type Rule = [RegExp, string | ((m: RegExpMatchArray) => string)];

const RULES: Rule[] = [
  // Wallet and network.
  [/^Connect a wallet first\.$/, "Connect your wallet to do this."],
  [/^Adena is not installed in this browser\.$/, "Adena isn't in this browser yet. Add it, then come back to this page."],
  [/^Adena is on (.+)\. Switch it to (.+)\.$/, (m) => `Adena is set to ${m[1]}. Switch it to ${m[2]} in Adena, then try again.`],
  [/^The active wallet in Adena changed\. Connect again\.$/, "Adena now shows a different wallet. Connect again to carry on."],
  [/^The chain could not be reached\./, "Blind Hat can't reach the network right now. Try again in a moment."],
  [/^The checking service could not be reached/, "The checking service isn't answering. Your round is safe; try again in a moment."],
  [/^The transaction was sent but has not shown in a block yet\./, "The network hasn't put it in a block yet, so it may still go through. Look at the page again in a minute before sending it once more."],
  [/^The network has stopped making blocks\./, "The network has stopped for now, so nothing can be sent. Try again once it is running."],
  [/^The wallet does not hold enough GNOT for this\.$/, "Your wallet needs a little more GNOT for this step."],
  [/^This browser's signing key has used its allowance for today\.$/, "This browser has used today's signing allowance, so Adena will ask you to sign instead."],
  [/^This browser's signing key has expired\.$/, "This browser's permission to sign has run out. Allow it again from your profile, or sign in Adena."],

  // Secrets and links.
  [/^This browser does not hold your secrets for this round\./, "This browser doesn't have your card's key. Paste your recovery code to open it."],
  [/^The secrets in this browser are not the ones you registered with\./, "This browser holds a different key from the one you joined with. Paste your recovery code to put the right one back."],
  [/^That recovery code is mistyped, or it is for another round or wallet\.$/, "That code doesn't match this round and wallet. Check each group of letters."],
  [/^That recovery code is not complete\./, "That code is missing some letters. Check it against the copy you saved."],
  [/^That recovery code is for another registration in this round\.$/, "That code is from an earlier time you shuffled in. Use the newest one you saved."],
  [/^This invitation link is damaged\./, "This invitation link is cut short. Ask the host to send it again."],
  [/^This link has been used\.$/, "Someone has already joined with this link. Ask the host for a new one."],

  // Starting the draw.
  [
    /^The hat changed less than (\d+) minutes ago\. Wait (\d+) more minutes for the checks\.$/,
    (m) => `You can start in ${m[2]} minutes. The hat stays still for ${m[1]} minutes after each change, so anyone can check it.`,
  ],
  [/^A round needs at least four members\.$/, "A round needs at least four people in the hat."],
  [/^(.+) still has to register again\.$/, (m) => `${m[1]} still needs to shuffle in again.`],
  [/^The hat is waiting for a wind-back to be restored\./, "The hat is being put back as it was before a card came out. That usually takes under a minute."],
  [/^Draw by must be at least a day after Start\./, "Everyone needs a day to open their card. Move “Open your card by” to at least a day away first."],
  [/^A check found a fault in this round\./, "A check caught a fault in the hat. It is being put right onchain; try again in a minute or two."],

  // Dates and phases.
  [/^Registration has closed\.$/, "Names closed on the round's “Names in by” date."],
  [/^The round has started\.$/, "The draw has started, so this can't change now."],
  [/^Not everyone has opened yet\.$/, "Your person shows once everyone has opened their card."],
  [/^Guesses run from exchange day until reveal night\.$/, "Guessing opens on exchange day and closes on reveal night."],
  [/^Reveals open on reveal night\.$/, "Revealing opens on reveal night."],
  [/^Keepsakes are made from exchange day\.$/, "Your keepsake can be made from exchange day."],
  [/^Only the host can do this\.$/, "Only the host can do this."],
  [/^Dates can only move later: (.+)\.$/, (m) => `Dates can only move later. Set “${dateLabel(m[1]!)}” back to where it was or later.`],
  [/^This date has passed and cannot change: (.+)\.$/, (m) => `“${dateLabel(m[1]!)}” has passed, so it stays as it was.`],
];

/** The client names dates as the realm does; people see the labels on the screens. */
function dateLabel(name: string): string {
  const key = ({ "register by": "registerBy", "draw by": "drawBy", "exchange day": "exchangeAt", "reveal night": "revealAt" } as const)[name as "draw by"];
  return key ? DATE_LABELS[key] : name;
}

/** The words for an error, in the app's voice. Sentences it does not know pass through unchanged. */
export function problemWords(e: unknown): string {
  if (e instanceof Problem && e.kind === "rejected") return "You declined in your wallet, so nothing was sent.";
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "Something went wrong. Try again.";
  for (const [re, out] of RULES) {
    const m = text.match(re);
    if (m) return typeof out === "string" ? out : out(m);
  }
  return text;
}
