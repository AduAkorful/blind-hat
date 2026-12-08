// Small pieces the round screens share: the round's dates, its host line and
// the eyebrow, so every screen names the round the same way.
import type { RoundView } from "@blind-hat/chain";
import { roundCalendar } from "@blind-hat/client";
import { useRead, useServices, useWallet } from "../../app/context.tsx";
import { navigate } from "../../app/route.tsx";
import { hatEvent, memberOf } from "../../app/stage.ts";
import { Button } from "../../ui/parts/Button.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Details, Notice, Panel } from "../../ui/parts/Panel.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { DATE_LABELS } from "../../ui/words.ts";
import { WalletCorner } from "../WalletCorner.tsx";
import s from "./round.module.css";

const DATE_KEYS = ["registerBy", "drawBy", "exchangeAt", "revealAt"] as const;

/** "Hat 7 · Office" — the line above every round screen's title. */
export const eyebrowOf = (r: RoundView): string => (r.title ? r.title : `Hat ${r.id}`);

/**
 * The host as people know them: their card's name, else their profile's
 * nickname, else "the host". Never their address, which means nothing to a guest.
 * `host` sits inside a sentence and `Host` starts one.
 */
export function useHost(r: RoundView): { host: string; Host: string } {
  const sv = useServices();
  const named = memberOf(r, r.host)?.name;
  const profile = useRead(named ? null : `wallet:${r.host}`, () => sv.reads.wallet(r.host));
  const n = named || profile.value?.nickname || "";
  return n ? { host: n, Host: n } : { host: "the host", Host: "The host" };
}

/** The round's dates as label and value rows. */
export function RoundDates({ round, label = "The dates", only }: { round: RoundView; label?: string; only?: readonly (typeof DATE_KEYS)[number][] }) {
  const keys = (only ?? DATE_KEYS).filter((k) => round[k] > 0);
  return (
    <Panel label={label}>
      <Details rows={keys.map((k) => [DATE_LABELS[k], dateLine(round[k], { time: k !== "exchangeAt" })])} />
    </Panel>
  );
}

/** The house rules as the host wrote them, kept as their own words. */
export function RoundRules({ round }: { round: RoundView }) {
  if (!round.rules) return null;
  return (
    <Panel label="House rules">
      <p className={s.rules}>{round.rules}</p>
    </Panel>
  );
}

/** Saves the round's dates as a calendar file. */
export function CalendarButton({ round }: { round: RoundView }) {
  const save = () => {
    const url = `${location.origin}/r/${round.id}`;
    const text = roundCalendar(round, url, Math.floor(Date.now() / 1000));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
    a.download = `blind-hat-${round.id}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("Calendar file saved. Open it to add the dates.");
  };
  return (
    <Button kind="secondary" small onClick={save}>
      Add the dates to your calendar
    </Button>
  );
}

/**
 * What took cards out of the hat, said once above the screen. `again` is true
 * when this person's own card came out with it and must go back in.
 */
export function HatNotice({ round, again }: { round: RoundView; again?: boolean }) {
  const e = hatEvent(round);
  if (!e) return null;
  if (e.kind === "cheat")
    return (
      <Notice title="Caught before any card opened">
        {`${e.who}'s shuffle didn't match its proof, so their card came out of the hat. `}
        {again ? "Everyone who shuffled in after them puts their card in again, you included." : "Nothing changes for you."}
      </Notice>
    );
  if (e.kind === "left")
    return (
      <Notice title={e.who ? `${e.who} is out of the round` : "Someone is out of the round"}>
        {again ? "Your card went in after theirs, so it came out of the hat too." : "Anyone who shuffled in after them puts their card in again."}
      </Notice>
    );
  const names = e.absent.length ? e.absent.join(", ") : "Someone";
  return (
    <Notice title="The hat is being drawn again">
      {`${names} didn't open in time, so the round goes on without them. Shuffle once more, then open again by ${dateLine(round.drawBy, { time: true })}.`}
    </Notice>
  );
}

/** The top bar on a round's page: the wallet, and the way to the host room for a host who plays too. */
export function RoundCorner({ round }: { round: RoundView }) {
  const me = useWallet().address;
  if (me !== round.host) return <WalletCorner />;
  return (
    <span className={s.corner}>
      <Button kind="secondary" small onClick={() => navigate(`/r/${round.id}/host`)}>
        Host room
      </Button>
      <WalletCorner />
    </span>
  );
}
