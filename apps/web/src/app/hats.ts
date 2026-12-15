// "Your hats": where each hat stands for the connected wallet, in one line, and
// whether it needs them. Built on `stageOf`, so it never disagrees with the round's own screen.
import type { RoundView } from "@blind-hat/chain";
import { dateLine } from "../ui/parts/DateLine.tsx";
import { activeOf, opensOf, stageOf } from "./stage.ts";
import { DATE_LABELS, occasionWords } from "../ui/words.ts";

export interface HatLine {
  /** "play" while the hat still has something to do; "done" once it is over or this wallet is out. */
  section: "play" | "done";
  line: string;
  /** Something is waiting on this wallet. */
  needsYou: boolean;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The state of one hat for `me`, at `now` (Unix seconds). */
export function hatLine(round: RoundView, me: string, now: number): HatLine {
  const play = (line: string, needsYou = false): HatLine => ({ section: "play", line, needsYou });
  const done = (line: string): HatLine => ({ section: "done", line, needsYou: false });
  const st = stageOf({ round, me, link: null, now });
  const names = plural(activeOf(round).filter((m) => m.joinPos >= 0).length, "name in", "names in");
  const closes = `Names ${now > round.registerBy ? "closed" : "close"} ${dateLine(round.registerBy)}`;

  switch (st.kind) {
    case "cancelled":
      return done("This hat was cancelled.");
    case "out":
      return done(st.why === "cheated" ? "Your card was taken out after a check failed." : "You're out of this hat.");
    case "closed":
      return done("Names closed before you shuffled in.");
    case "declined":
      return done("The host declined your request.");
    case "not-invited":
    case "link-used":
    case "invitation":
    case "ask":
      return done("You aren't part of this hat.");
    case "requested":
      return play("Waiting for the host to approve you.");
    case "join":
      return play(round.host === me ? `You're hosting and playing. Put your own card in. ${closes}.` : `You're invited. ${closes}.`, true);
    case "again":
      return play("Shuffle your card in again.", true);
    case "mix":
      return play("Shuffle the hat once more.", true);
    case "asked-to-leave":
      return play("The host asked you to step out. It takes one signature.", true);
    case "waiting":
      return play(`${names[0]!.toUpperCase()}${names.slice(1)}. ${closes}.`);
    case "host":
      return play(round.startedAt === 0 ? `You're hosting. ${names[0]!.toUpperCase()}${names.slice(1)}.` : "You're hosting. The draw is under way.");
    case "open":
      return play(`The draw has begun. Open your card by ${dateLine(round.drawBy, { time: true })}.`, true);
    case "opened": {
      const o = opensOf(round);
      return play(`Waiting for ${plural(o.total - o.opened, "card", "cards")} to open.`);
    }
    case "drawn":
      switch (st.phase) {
        case "person":
          return play(`Your person is ready. Exchange day is ${dateLine(round.exchangeAt)}.`);
        case "guess":
          return play(`Guess your ${occasionWords(round.occasion).giver}, or just make your keepsake.`, true);
        case "keep":
          return play("Make your keepsake.", true);
        case "reveal":
          return play("Reveal night: show your card.", true);
        case "night":
          return round.phase === "Finished" || round.refunded ? done("Finished.") : play("Reveal night is under way.");
      }
  }
}

/** Whether a hat is worth a group page: it finished with an ornament made. */
export const hasGroup = (round: RoundView): boolean => !round.cancelled && round.startedAt !== 0;

/** The one step a hat's card leads to: a button's words and where it goes. */
export function nextStep(round: RoundView, me: string, now: number): { label: string; to: string } {
  const at = `/r/${round.id}`;
  const st = stageOf({ round, me, link: null, now });
  switch (st.kind) {
    case "join":
      return { label: "Put your card in", to: at };
    case "again":
      return { label: "Shuffle your card in again", to: at };
    case "mix":
      return { label: "Shuffle the hat", to: at };
    case "asked-to-leave":
      return { label: "Step out", to: at };
    case "host":
      return { label: "Open the host room", to: `${at}/host` };
    case "open":
      return { label: "Open your card", to: at };
    case "drawn":
      switch (st.phase) {
        case "person":
          return { label: "See your person", to: at };
        case "guess":
          return { label: `Guess your ${occasionWords(round.occasion).giver}`, to: at };
        case "keep":
          return { label: "Make your keepsake", to: at };
        case "reveal":
          return { label: "Reveal your card", to: at };
        case "night":
          return { label: "See reveal night", to: at };
      }
      break;
  }
  return { label: "See the hat", to: at };
}

/** A hat's dates in order, with which one is next. Reveal night is left out when the hat has none. */
export function hatDates(round: RoundView, now: number): { key: keyof typeof DATE_LABELS; at: number; state: "past" | "next" | "later" }[] {
  const all = [
    ["registerBy", round.registerBy],
    ["drawBy", round.drawBy],
    ["exchangeAt", round.exchangeAt],
    ...(round.revealAt > round.exchangeAt ? [["revealAt", round.revealAt]] : []),
  ] as [keyof typeof DATE_LABELS, number][];
  const next = all.findIndex(([, at]) => at > now);
  return all.map(([key, at], i) => ({ key, at, state: next === -1 || i < next ? "past" : i === next ? "next" : "later" }));
}
