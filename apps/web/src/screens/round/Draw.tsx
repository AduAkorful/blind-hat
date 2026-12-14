import { type Recipient, flows } from "@blind-hat/client";
import { useEffect, useState } from "react";
import { useJob, useServices } from "../../app/context.tsx";
import { Link } from "../../app/route.tsx";
import { opensOf } from "../../app/stage.ts";
import { InHat } from "../../ui/parts/InHat.tsx";
import { Paper } from "../../ui/parts/Paper.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Dots, Notice, Panel, Small } from "../../ui/parts/Panel.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Slip } from "../../ui/parts/Slip.tsx";
import { problemWords } from "../../ui/words.ts";
import { RoundCorner, RoundDates, RoundRules, eyebrowOf, useHost } from "./RoundBits.tsx";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

/** The draw has begun: the one visit that opens this member's card. */
export function OpenCard({ round, refresh }: RoundProps) {
  const sv = useServices();
  const job = useJob<string>();
  const go = () => void job.run((p) => flows.open(sv.app(), round.id, p)).then((tx) => tx && refresh());
  return (
    <Screen
      layout="split"
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title="The draw has begun"
      lede="Open your card once. When everyone has opened theirs, you'll see who you give to."
      art={
        <InHat className={s.card}>
          <Slip label="Your card, sealed" />
          <p className={s.cardLine}>Open by {dateLine(round.drawBy, { time: true })}</p>
        </InHat>
      }
      artFirst
      foot={
        <Button onClick={go} busy={job.state === "running" ? (job.progress?.step ?? "Opening…") : undefined}>
          {job.state === "failed" ? "Try again" : "Open my card"}
        </Button>
      }
    >
      <div className={s.stack}>
        {job.state === "failed" ? <Notice title="Your card isn't open yet">{problemWords(job.error)}</Notice> : null}
        <Small>Opening shows nothing yet, to you or anyone. It adds your piece so every card can be read.</Small>
      </div>
    </Screen>
  );
}

/** Opened; the others have not all opened yet. */
export function Opened({ round }: RoundProps) {
  const { host } = useHost(round);
  const o = opensOf(round);
  const left = o.total - o.opened;
  return (
    <Screen
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title={left === 1 ? "Waiting for one card" : `Waiting for ${left} cards`}
      lede="Your card is open. Your person shows here once everyone has opened theirs."
      art={
        <InHat className={s.card}>
          <Slip label="Your card, opened and still sealed to you" />
          <Dots done={o.opened} total={o.total} label={`${o.opened} of ${o.total} cards open`} />
          <p className={s.cardLine}>
            {o.opened} of {o.total} open
          </p>
        </InHat>
      }
      artFirst
    >
      <div className={s.stack}>
        {left > 0 && left <= 3 ? <Small center>Still to open: {o.waitingFor.join(", ")}.</Small> : null}
        <Small center>
          Everyone has until {dateLine(round.drawBy, { time: true })}. If someone misses it, {host} can draw again without them.
        </Small>
        <Small center>
          Every opened card carries a proof. <Link to={`/r/${round.id}/check`}>Check it yourself</Link>
        </Small>
      </div>
    </Screen>
  );
}

/** Everyone opened: the folded card that opens to show the person this member gives to. */
export function Person({ round, words, onBack }: RoundProps & { onBack?: () => void }) {
  const sv = useServices();
  const job = useJob<Recipient | null>();
  const [broken, setBroken] = useState(false);
  const [shown, setShown] = useState(false);
  const unfold = () => {
    setBroken(true);
    // Let the halves part before the name shows; at once when motion is reduced.
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => setShown(true), still ? 0 : 800);
  };
  const read = () => void job.run((p) => flows.recipient(sv.app(), round.id, p));
  useEffect(() => {
    read();
    // Reads once when the screen opens; the card waits for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const who = job.result;
  const until = round.revealAt > 0 ? "reveal night" : "exchange day";

  if (!shown || job.state !== "done" || !who)
    return (
      <Screen
        corner={<RoundCorner round={round} />}
        eyebrow={eyebrowOf(round)}
        title="Your person is ready"
        lede="Unfold it to see who you give to. Only this browser can read it."
        art={
          <InHat className={s.card}>
            <Slip open={broken} onOpen={job.state === "done" && who ? unfold : undefined} label="Unfold your card">
              <span>you give to</span>
              <strong>{who?.name}</strong>
            </Slip>
            <p className={s.cardLine}>{job.state === "running" ? (job.progress?.step ?? "Reading your card…") : job.state === "done" && who ? "Tap your card to unfold it" : ""}</p>
          </InHat>
        }
        artFirst
        foot={
          job.state === "failed" || (job.state === "done" && !who) ? (
            <Button onClick={read}>Read my card again</Button>
          ) : (
            <Button onClick={unfold} disabled={job.state !== "done" || broken} busy={job.state === "running" ? "Reading your card…" : undefined}>
              Unfold my card
            </Button>
          )
        }
      >
        {job.state === "failed" ? <Notice title="Your card couldn't be read">{problemWords(job.error)}</Notice> : null}
        {job.state === "done" && !who ? <Notice title="Your card couldn't be read">The pieces on the chain don't add up to a name for this browser's key. If you shuffled in from another browser, restore your recovery code there.</Notice> : null}
      </Screen>
    );

  return (
    <Screen
      layout="split"
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      art={
        <InHat className={s.card}>
          <Paper className={s.person}>
          <p className={s.cardEyebrow}>You give to</p>
          <p className={s.cardName}>{who.name}</p>
          </Paper>
          <p className={s.cardLine}>Keep it to yourself until {until}.</p>
        </InHat>
      }
      artFirst
      title={<span className="visually-hidden">You give to {who.name}</span>}
      foot={onBack ? <Button kind="secondary" onClick={onBack}>Back</Button> : undefined}
    >
      <div className={s.stack}>
        <Panel label="Their wish">{who.wish ? <p className={s.wish}>{who.wish}</p> : <p className={s.rules}>No wish this time. Surprise them.</p>}</Panel>
        <RoundDates round={round} only={["exchangeAt", "revealAt"]} />
        <RoundRules round={round} />
        <Small>{round.revealAt > 0 ? `From exchange day until reveal night, you can guess who your ${words.giver} was.` : "On exchange day, you can make a keepsake from this round."}</Small>
      </div>
    </Screen>
  );
}

/** This browser does not hold the card's key: the recovery code puts it back. */
export function Restore({ round, onRestored }: RoundProps & { onRestored: () => void }) {
  const sv = useServices();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await flows.restoreSecrets(sv.app(), round.id, code);
      onRestored();
    } catch (e) {
      setError(problemWords(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title="Open with your recovery code"
      lede="This browser doesn't have your card's key. Paste the code you saved when you shuffled in."
      foot={
        <Button onClick={() => void go()} disabled={!code.trim()} busy={busy ? "Checking the code…" : undefined}>
          Use this code
        </Button>
      }
    >
      <div className={s.stack}>
        {error ? <Notice title="Not restored">{error}</Notice> : null}
        <Field label="Recovery code" value={code} onChange={setCode} mono spellCheck={false} placeholder="BH1-…" onEnter={() => code.trim() && !busy && void go()} hint="It starts with BH1. The code stays in this browser." />
      </div>
    </Screen>
  );
}

/** The host asked this member to leave after their card went in. */
export function AskedToLeave({ round, refresh }: RoundProps) {
  const sv = useServices();
  const { Host } = useHost(round);
  const job = useJob<string>();
  const go = () => void job.run((p) => flows.leave(sv.app(), round.id, p)).then((tx) => tx && refresh());
  return (
    <Screen
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title={`${Host} took you off the list`}
      lede="Your card is still in the hat. One signature takes it out cleanly, so nobody has to shuffle in again."
      art={
        <InHat className={s.card}>
          <Slip label="Your card" />
        </InHat>
      }
      artFirst
      foot={
        <Button onClick={go} busy={job.state === "running" ? (job.progress?.step ?? "Taking your card out…") : undefined}>
          Take my card out
        </Button>
      }
    >
      {job.state === "failed" ? <Notice title="Your card is still in">{problemWords(job.error)}</Notice> : <Small>If you don't, the host can wind the hat back without you; the people after you then shuffle in again.</Small>}
    </Screen>
  );
}
