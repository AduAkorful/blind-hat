// Exchange day and reveal night: the guess, keeping the ornament, revealing
// your card, the circle as it fills in, and the Detective prize. The realm
// decides who guessed right and who may claim; these screens show it.
import type { MemberView, RoundView } from "@blind-hat/chain";
import { flows, gnot, isDetective, keepsakePicture } from "@blind-hat/client";
import { useState } from "react";
import { useRead, useServices, useWallet } from "../../app/context.tsx";
import { Link, navigate } from "../../app/route.tsx";
import { activeOf, circleOf, memberOf, pairOf, revealsOf, shortAddress } from "../../app/stage.ts";
import { ArchFrame } from "../../ui/parts/ArchFrame.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { Circle, CircleList, type CircleSlot } from "../../ui/parts/Circle.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Ornament } from "../../ui/parts/Ornament.tsx";
import { Notice, Panel, Small } from "../../ui/parts/Panel.tsx";
import { PublicNote } from "../../ui/parts/PublicNote.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Seal } from "../../ui/parts/Seal.tsx";
import { Sheet } from "../../ui/parts/Sheet.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { useAct } from "../host/HostBits.tsx";
import { Person } from "./Draw.tsx";
import { RoundCorner, RoundDates, eyebrowOf } from "./RoundBits.tsx";
import { aboutGnot } from "../../ui/words.ts";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

const nameOf = (m: MemberView): string => m.name || shortAddress(m.addr);

/** The connected wallet's member record; the round screen only shows these screens to a member. */
function useMine(round: RoundView): MemberView {
  const me = useWallet().address;
  return memberOf(round, me)!;
}

/** The circle's slots, in card order, with the reader marked. */
export function slotsOf(r: RoundView, me: string | null): CircleSlot[] {
  return circleOf(r).map((m, k) => ({ key: m?.addr ?? `card-${k}`, name: m ? nameOf(m) : null, you: !!m && m.addr === me }));
}

/**
 * A member's ornament, drawn here from what the realm says it is made of. Read
 * again as reveals and guesses land, because its charms are live.
 */
export function useOrnament(round: RoundView | null, m: MemberView | undefined) {
  const sv = useServices();
  const r = round ? revealsOf(round) : { revealed: 0, guessed: 0 };
  const tid = m?.keepsake ?? "";
  return useRead(tid ? `ornament:${tid}:${r.revealed}:${r.guessed}` : null, () => keepsakePicture(sv.rpc, sv.cfg.realm, tid));
}

export function MyOrnament({ round, m, size, alt }: { round: RoundView; m: MemberView; size?: number; alt?: string }) {
  const pic = useOrnament(round, m);
  return <Ornament svg={pic.value?.svg} alt={alt ?? `${nameOf(m)}'s ornament from this round`} size={size} plinth />;
}

/** From exchange day until reveal night: one guess at your giver, or just keep the ornament. */
export function Guess(props: RoundProps) {
  const { round, words, refresh } = props;
  const sv = useServices();
  const m = useMine(round);
  const act = useAct();
  const [pick, setPick] = useState<string | null>(m.guess || null);
  const [person, setPerson] = useState(false);
  // The person you give to can't be your giver. Read from this browser when it knows; never required.
  const mine = useRead(`recipient:${round.id}:${round.redraws}`, () => flows.recipient(sv.app(), round.id).catch(() => null));
  if (person) return <Person {...props} onBack={() => setPerson(false)} />;

  const faces = activeOf(round)
    .filter((x) => x.addr !== m.addr && x.addr !== mine.value?.addr)
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const guessed = m.guess ? memberOf(round, m.guess) : undefined;
  const picked = pick ? memberOf(round, pick) : undefined;
  const prize = round.detectivePot > 0 ? `, and a share of the Detective prize (${gnot(BigInt(round.detectivePot))} in all)` : "";
  const send = () =>
    pick && void act.run("guess", () => flows.guess(sv.app(), round.id, pick), m.guess ? "Your guess is changed." : "Your guess is in.").then((x) => x !== null && refresh());
  const keep = () => void act.run("keep", () => flows.keep(sv.app(), round.id), "Your ornament is made.").then((x) => x !== null && refresh());

  return (
    <Screen
      layout="wide"
      corner={<RoundCorner round={round} />}
      eyebrow={`Exchange day · ${eyebrowOf(round)}`}
      title={`Who was your ${words.giver}?`}
      lede={
        guessed
          ? `You guessed ${nameOf(guessed)}. You can change it until reveal night.`
          : `You have your gift. Pick one name before reveal night. Get it right and your ornament earns the Detective charm${prize}.`
      }
      foot={
        <>
          <Button onClick={send} disabled={!pick || pick === m.guess} busy={act.busy === "guess" ? "Sending your guess…" : undefined}>
            {m.guess && picked && pick !== m.guess ? `Change my guess to ${nameOf(picked)}` : m.guess ? "Your guess is in" : "Lock in my guess"}
          </Button>
          {m.keepsake === "" && !m.guess ? (
            <Button kind="link" onClick={keep} busy={act.busy === "keep" ? "Making your ornament…" : undefined}>
              Skip guessing, keep my ornament
            </Button>
          ) : null}
        </>
      }
      side={
        <div className={s.stack}>
          {m.keepsake ? (
            <Panel label="Your ornament">
              <div className={s.ornamentSide}>
                <MyOrnament round={round} m={m} size={150} />
                <Button kind="secondary" small onClick={() => navigate(`/r/${round.id}/ornament`)}>
                  See your ornament
                </Button>
              </div>
            </Panel>
          ) : null}
          <RoundDates round={round} only={["exchangeAt", "revealAt"]} />
          <Button kind="link" onClick={() => setPerson(true)}>
            See who you give to
          </Button>
        </div>
      }
    >
      <div className={s.stack}>
        {act.problem ? <Notice title="That didn't go through">{act.problem}</Notice> : null}
        <div className={s.faces} role="group" aria-label={`Who was your ${words.giver}?`}>
          {faces.map((f) => (
            <button key={f.addr} type="button" className={s.face} aria-pressed={pick === f.addr} onClick={() => setPick(f.addr)}>
              <span className={s.faceCard} aria-hidden="true">
                {nameOf(f).slice(0, 1).toUpperCase()}
              </span>
              <span className={s.faceName}>{nameOf(f)}</span>
            </button>
          ))}
        </div>
        <Small>
          The answer comes on reveal night, {dateLine(round.revealAt, { time: true })}. <PublicNote>Your guess is public</PublicNote>
        </Small>
      </div>
    </Screen>
  );
}

/** Exchange day in a round with no reveal night: keep the ornament. */
export function Keep(props: RoundProps) {
  const { round, refresh } = props;
  const sv = useServices();
  const m = useMine(round);
  const act = useAct();
  const [person, setPerson] = useState(false);
  if (person) return <Person {...props} onBack={() => setPerson(false)} />;
  const kept = m.keepsake !== "";
  return (
    <Screen
      layout="split"
      corner={<RoundCorner round={round} />}
      eyebrow={`Exchange day · ${eyebrowOf(round)}`}
      title={kept ? "Your ornament is made" : "Gifts change hands today"}
      lede={kept ? "Drawn from this round's hat and your card, so nobody else's looks like it." : "Keep an ornament drawn from this round's hat and your card. It's yours alone."}
      art={
        kept ? (
          <MyOrnament round={round} m={m} size={240} />
        ) : (
          <ArchFrame closed className={s.card}>
            <Seal size={88} label="This round's seal" />
            <p className={s.cardLine}>Exchange day</p>
          </ArchFrame>
        )
      }
      artFirst
      foot={
        <>
          {kept ? (
            <Button onClick={() => navigate(`/r/${round.id}/ornament`)}>See your ornament</Button>
          ) : (
            <Button
              onClick={() => void act.run("keep", () => flows.keep(sv.app(), round.id), "Your ornament is made.").then((x) => x !== null && refresh())}
              busy={act.busy ? "Making your ornament…" : undefined}
            >
              Keep my ornament
            </Button>
          )}
          <Button kind="link" onClick={() => setPerson(true)}>
            See who you give to
          </Button>
        </>
      }
    >
      {act.problem ? <Notice title="Your ornament isn't made yet">{act.problem}</Notice> : null}
    </Screen>
  );
}

/** Reveal night, before this member's card is shown. */
export function RevealCard({ round, words, refresh }: RoundProps) {
  const sv = useServices();
  const m = useMine(round);
  const act = useAct();
  const r = revealsOf(round);
  const guessed = m.guess ? memberOf(round, m.guess) : undefined;
  const go = () => void act.run("reveal", () => flows.reveal(sv.app(), round.id)).then((x) => x !== null && refresh());
  return (
    <Screen
      layout="split"
      corner={<RoundCorner round={round} />}
      eyebrow={`Reveal night · ${eyebrowOf(round)}`}
      title={`${words.yourGiver} is one tap away`}
      lede={`Reveal your card and the circle shows who gave to you. ${guessed ? `You guessed ${nameOf(guessed)}.` : "You didn't guess this time."}`}
      art={<Circle slots={slotsOf(round, m.addr)} label={`The circle: ${r.revealed} of ${r.total} cards revealed`} />}
      foot={
        <Button onClick={go} busy={act.busy ? "Revealing your card…" : undefined}>
          {act.problem ? "Try again" : "Reveal my card"}
        </Button>
      }
    >
      <div className={s.stack}>
        {act.problem ? <Notice title="Your card isn't revealed yet">{act.problem}</Notice> : null}
        <p className={s.status}>{r.revealed === 0 ? "Nobody has revealed yet." : `${r.revealed} of ${r.total} cards revealed.`}</p>
        <Small>
          Revealing shows everyone which card was yours. <PublicNote />
        </Small>
      </div>
    </Screen>
  );
}

/** Reveal night, this member's card shown: their giver, the charms, the circle and the prize. */
export function Night({ round, words, refresh, now }: RoundProps) {
  const m = useMine(round);
  const [sheet, setSheet] = useState(false);
  const { santa, to } = pairOf(round, m.addr);
  const r = revealsOf(round);
  const detective = isDetective(round, m.addr);
  const guessed = m.guess ? memberOf(round, m.guess) : undefined;
  const ghost = to !== null && to.guess !== "" && to.guess !== m.addr;
  const slots = slotsOf(round, m.addr);

  let lede: string;
  if (!santa) lede = "Their name shows here once they reveal their card.";
  else if (detective) lede = "You guessed right!";
  else if (guessed) lede = `You guessed ${nameOf(guessed)}.`;
  else lede = "You didn't guess this time.";

  const charms: string[] = [];
  if (detective) charms.push(`Detective · you named your ${words.giver}`);
  if (ghost && to) charms.push(`Ghost · ${nameOf(to)} didn't guess you`);
  if (m.addr === round.host) charms.push("Host · you ran this round");

  return (
    <Screen
      layout="split"
      corner={<RoundCorner round={round} />}
      eyebrow={`Reveal night · ${eyebrowOf(round)}`}
      title={santa ? `${words.yourGiver} was ${nameOf(santa)}` : `${words.yourGiver} hasn't revealed yet`}
      lede={lede}
      art={m.keepsake ? <MyOrnament round={round} m={m} size={240} /> : <Circle slots={slots} first={m.card} label={`The circle: ${r.revealed} of ${r.total} cards revealed`} />}
      artFirst
      foot={
        <>
          {m.keepsake ? <Button onClick={() => navigate(`/r/${round.id}/ornament`)}>See your ornament</Button> : null}
          <Button kind="secondary" onClick={() => setSheet(true)}>
            See the whole circle
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        {charms.length ? (
          <ul className={s.charms}>
            {charms.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : null}
        {to && to.guess === m.addr ? <Small>{nameOf(to)} guessed you.</Small> : null}
        <Prize round={round} words={words} refresh={refresh} now={now} />
        {m.keepsake ? (
          <Panel label="The circle" aside={`${r.revealed} of ${r.total} revealed`}>
            <Circle slots={slots} first={m.card} label={`The circle: ${r.revealed} of ${r.total} cards revealed`} />
          </Panel>
        ) : null}
        <Link to={`/r/${round.id}/group`}>See this group's other hats</Link>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="The whole circle">
        <CircleList slots={slots} />
      </Sheet>
    </Screen>
  );
}

/** The Detective prize, for a member who named their giver. Nothing when there is no prize or no win. */
function Prize({ round, words, refresh, now }: RoundProps) {
  const sv = useServices();
  const act = useAct();
  const me = useWallet().address ?? "";
  const m = memberOf(round, me);
  const won = round.prizeFixed ? round.winners.includes(me) && round.share > 0 : round.detectivePot > 0 && isDetective(round, me);
  if (!m || !won) return null;
  const { prizeAfter, prizeWindow } = sv.cfg.timing;
  const opens = round.revealAt + prizeAfter;
  const closes = opens + prizeWindow;
  const sofar = activeOf(round).filter((x) => isDetective(round, x.addr)).length;
  const share = round.prizeFixed ? BigInt(round.share) : BigInt(round.detectivePot) / BigInt(Math.max(sofar, 1));
  const aside = round.prizeFixed ? gnot(share) : aboutGnot(share);

  let body;
  if (m.claimed) body = <p className={s.rules}>Claimed. It's in your wallet.</p>;
  else if (now < opens)
    body = (
      <p className={s.rules}>
        Your share opens {dateLine(opens, { time: true })}. It's split among everyone who named their {words.giver}: {sofar} so far.
      </p>
    );
  else if (now < closes)
    body = (
      <div className={s.stack}>
        <p className={s.rules}>Claim it by {dateLine(closes, { time: true })}.</p>
        <div>
          <Button
            small
            busy={act.busy ? "Waiting for your wallet…" : undefined}
            onClick={() => void act.run("claim", () => flows.claimPrize(sv.app(), round.id)).then((x) => x !== null && (toast("Claimed. It's in your wallet."), refresh()))}
          >
            Claim my share
          </Button>
        </div>
      </div>
    );
  else body = <p className={s.rules}>The claim window closed {dateLine(closes, { time: true })}.</p>;

  return (
    <Panel label="Detective prize" aside={aside}>
      {act.problem ? <Notice title="Not claimed yet">{act.problem}</Notice> : null}
      {body}
    </Panel>
  );
}
