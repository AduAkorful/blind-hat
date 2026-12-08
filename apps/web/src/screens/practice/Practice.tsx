// `/practice`: a whole round in this tab, with no wallet and no chain. You and
// five practice guests use the real flows and the real shuffle, in the worker,
// on a local table that mirrors the realm (packages/client practice.ts).
// Every screen says it is practice; nothing is sent and nothing is saved.
import type { RoundView } from "@blind-hat/chain";
import { LIMITS, type Progress, type Recipient, isDetective } from "@blind-hat/client";
import { PRACTICE_OCCASIONS, Practice } from "@blind-hat/client/practice";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useServices } from "../../app/context.tsx";
import { navigate } from "../../app/route.tsx";
import { pairOf, revealsOf } from "../../app/stage.ts";
import { ArchFrame } from "../../ui/parts/ArchFrame.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { Circle, CircleList } from "../../ui/parts/Circle.tsx";
import { DealtTable, type Seat } from "../../ui/parts/DealtTable.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Ornament } from "../../ui/parts/Ornament.tsx";
import { Dots, Notice, Panel, Small } from "../../ui/parts/Panel.tsx";
import { ProofPips } from "../../ui/parts/ProofPips.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Seal } from "../../ui/parts/Seal.tsx";
import { Sheet } from "../../ui/parts/Sheet.tsx";
import { type OccasionWords, occasionWords, problemWords } from "../../ui/words.ts";
import h from "../host/host.module.css";
import { slotsOf } from "../round/Exchange.tsx";
import s from "../round/round.module.css";
import p from "./practice.module.css";

const COUNT = ["No one", "One", "Two", "Three", "Four", "Five", "Six"];
const enc = new TextEncoder();
const still = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A beat between the guests' steps, so each one can be seen landing. */
const beat = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, still() ? ms / 4 : ms));

type Step = "name" | "table" | "seal" | "guess" | "reveal" | "end";

export interface PracticeProps {
  occasion: string | null;
  /** The round whose invitation led here, and its link key. */
  from: number | null;
  link: string | null;
}

const known = (o: string | null): o is string => !!o && PRACTICE_OCCASIONS.some((x) => x.key === o);

function useRoundOf(game: Practice): RoundView {
  return useSyncExternalStore(
    (l) => game.round.subscribe(l),
    () => game.round.get(),
  );
}

const Corner = () => <span className={p.tag}>Practice</span>;

export function PracticeScreen({ occasion: given, from, link }: PracticeProps) {
  const [occasion, setOccasion] = useState(known(given) ? given : PRACTICE_OCCASIONS[0].key);
  const [name, setName] = useState("");
  const [game, setGame] = useState<Practice | null>(null);
  const [round, setRound] = useState(0);
  const words = occasionWords(occasion);
  const again = () => {
    setGame(null);
    setRound((n) => n + 1);
  };
  if (!game) return <NameStep occasion={occasion} fixed={known(given) && from !== null} onOccasion={setOccasion} name={name} onName={setName} onReady={setGame} />;
  return <Played key={round} game={game} name={name.trim()} words={words} from={from} link={link} onAgain={again} />;
}

/** Your name, and which occasion to practise. */
function NameStep({
  occasion,
  fixed,
  onOccasion,
  name,
  onName,
  onReady,
}: {
  occasion: string;
  fixed: boolean;
  onOccasion: (o: string) => void;
  name: string;
  onName: (n: string) => void;
  onReady: (g: Practice) => void;
}) {
  const sv = useServices();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // "a Secret Santa round" keeps its capitals; "a birthday round" reads as a common noun.
  const named = PRACTICE_OCCASIONS.find((o) => o.key === occasion)?.label ?? "gift";
  const label = occasion === "secret-santa" ? named : named.toLowerCase();
  const over = enc.encode(name).length > LIMITS.name;
  const ready = name.trim() !== "" && !over;
  const go = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      onReady(await Practice.begin({ jobs: sv.jobs, occasion }));
    } catch (e) {
      setProblem(problemWords(e));
      setBusy(false);
    }
  };
  const initial = name.trim().slice(0, 1).toUpperCase() || "?";
  return (
    <Screen
      layout="split"
      corner={<Corner />}
      eyebrow="Practice · no wallet needed"
      title="Try the whole draw in a minute"
      lede={`You and five practice guests play a ${label} round. Your browser does the real shuffle. Nothing is sent anywhere and nothing is saved.`}
      art={
        <ArchFrame closed className={p.arch}>
          <p className={p.archEyebrow}>Practice round</p>
          <div className={p.deck} aria-hidden="true">
            {[initial, "A", "B", "C", "D", "E"].map((c, i) => (
              <span key={i} className={i === 0 ? `${p.deckCard} ${p.you}` : p.deckCard}>
                {c}
              </span>
            ))}
          </div>
        </ArchFrame>
      }
      artFirst
      foot={
        <Button onClick={() => void go()} disabled={!ready} busy={busy ? "Setting the table…" : undefined}>
          Put my name in
        </Button>
      }
    >
      <div className={s.stack}>
        {problem ? <Notice title="The practice didn't start">{problem}</Notice> : null}
        <Field label="Your name for the practice" value={name} onChange={onName} maxBytes={LIMITS.name} hint="Only for this practice. It stays in this tab." onEnter={() => void go()} />
        {fixed ? null : (
          <fieldset className={h.group}>
            <legend className={h.legend}>Practising</legend>
            <div className={h.segments} role="radiogroup" aria-label="Practising">
              {PRACTICE_OCCASIONS.map((o) => (
                <button key={o.key} type="button" role="radio" aria-checked={occasion === o.key} className={h.segment} onClick={() => onOccasion(o.key)}>
                  {o.label}
                </button>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </Screen>
  );
}

interface PlayedProps {
  game: Practice;
  name: string;
  words: OccasionWords;
  from: number | null;
  link: string | null;
  onAgain: () => void;
}

/** The round itself, from your shuffle to reveal night. */
function Played(props: PlayedProps) {
  const { game } = props;
  const round = useRoundOf(game);
  const [step, setStep] = useState<Step>("table");
  const [problem, setProblem] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** Runs a part of the round; a failure stops the practice with the reason. */
  const play = async (part: () => Promise<void>): Promise<boolean> => {
    try {
      await part();
      return alive.current;
    } catch (e) {
      if (alive.current) setProblem(problemWords(e));
      return false;
    }
  };

  if (problem)
    return (
      <Screen
        corner={<Corner />}
        eyebrow="Practice"
        title="The practice stopped"
        lede="Nothing was lost: a practice keeps nothing. Start it again from the top."
        foot={<Button onClick={props.onAgain}>Start the practice again</Button>}
      >
        <Notice title="What happened">{problem}</Notice>
      </Screen>
    );

  const shared = { ...props, round, play, next: (x: Step) => alive.current && setStep(x) };
  switch (step) {
    case "table":
      return <Table {...shared} />;
    case "seal":
      return <SealStep {...shared} />;
    case "guess":
      return <GuessStep {...shared} />;
    case "reveal":
      return <RevealStep {...shared} />;
    case "end":
      return <End {...shared} />;
    default:
      return null;
  }
}

interface StepProps extends PlayedProps {
  round: RoundView;
  play: (part: () => Promise<void>) => Promise<boolean>;
  next: (s: Step) => void;
}

/** Your shuffle with its proof, the guests shuffling in, the start and the opens. */
function Table({ game, name, round, play, next }: StepProps) {
  const [mine, setMine] = useState<Progress | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const began = useRef(false);

  // Runs once per practice: StrictMode mounts twice, and the table must only be dealt once.
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    void play(async () => {
      await game.join(name, "", setMine);
      await beat(700);
      await game.guestsJoin(async (g) => {
        setCurrent(g.addr);
        await beat(250);
      });
      setCurrent(null);
      await beat(500);
      await game.start();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inHat = round.members.length;
  const started = round.startedAt !== 0;
  const opened = round.members.filter((m) => m.opened).length;
  const seats: Seat[] = [
    { key: game.you, name, state: round.members.some((m) => m.addr === game.you) ? "sealed" : "checking", you: true },
    ...game.guests.map((g): Seat => {
      const inn = round.members.some((m) => m.addr === g.addr);
      return { key: g.addr, name: g.name, state: g.addr === current ? "checking" : inn ? "sealed" : "invited", fresh: inn || g.addr === current };
    }),
  ];
  const hostName = game.guests[0]!.name;
  const done = inHat > 0 ? 80 : (mine?.done ?? 0);
  const guest = game.guests.find((g) => g.addr === current);

  let lede: string;
  if (inHat === 0) lede = "Your browser is shuffling the hat and proving it, 80 times over. In a real round, this proof is what lets anyone check the shuffle without seeing whose card is whose.";
  else if (!started) lede = "Your card went in for real: your browser shuffled the hat and proved it. Now the practice guests put theirs in.";
  else lede = `Everyone is in, and ${hostName}, who hosts this practice, started the draw. Open your card: in a real round, it's your one visit after the start.`;

  let status: string;
  if (inHat === 0) status = mine?.step ?? "Getting ready";
  else if (guest) status = `${guest.name} is shuffling in…`;
  else if (!started) status = `${hostName} is starting the draw…`;
  else if (opening) status = opened === 0 ? "Making your open pieces…" : `${opened} of 6 cards opened`;
  else status = "The draw has started.";

  const open = () => {
    setOpening(true);
    void play(async () => {
      await game.open();
      await beat(400);
      await game.guestsOpen(() => beat(350));
      await beat(500);
      next("seal");
    });
  };

  return (
    <Screen
      layout="wide"
      corner={<Corner />}
      eyebrow="Practice · nothing is saved"
      title={`${COUNT[inHat]} of six in the hat`}
      lede={lede}
      art={<DealtTable seats={seats} label="The practice table" />}
      foot={
        <>
          <Button onClick={open} disabled={!started} busy={opening ? "Opening the cards…" : undefined}>
            Open my card
          </Button>
          {started ? null : <Small center>Opening waits until everyone is in.</Small>}
        </>
      }
      side={
        <div className={s.stack}>
          <Panel label="In a real round">
            <p className={s.rules}>This part takes days: people join when the invitation reaches them, and the checking service reads every shuffle as it lands. Here the guests join in seconds.</p>
          </Panel>
          {opening ? (
            <Panel label="Opening" aside={`${opened} of 6`}>
              <Dots done={opened} total={6} label={`${opened} of 6 cards opened`} />
            </Panel>
          ) : null}
        </div>
      }
    >
      <div className={s.stack}>
        <Panel label="Your shuffle" aside={`${done} of 80 proofs`}>
          <ProofPips done={done} label="Proving your shuffle is fair" />
        </Panel>
        <p className={s.status} aria-live="polite">
          {status}
        </p>
      </div>
    </Screen>
  );
}

/** Your person, behind the seal. */
function SealStep({ game, words, play, next }: StepProps) {
  const [who, setWho] = useState<Recipient | null>(null);
  const [broken, setBroken] = useState(false);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void play(async () => {
      const r = await game.recipient();
      if (!r) throw new Error("Your card couldn't be read.");
      if (live) setWho(r);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const breakSeal = () => {
    setBroken(true);
    setTimeout(() => setShown(true), still() ? 0 : 800);
  };
  const skip = () => {
    setBusy(true);
    void play(async () => {
      await game.skipToExchange();
      next("guess");
    });
  };

  if (!shown || !who)
    return (
      <Screen
        corner={<Corner />}
        eyebrow="Practice · draw day"
        title="Your person is ready"
        lede="Every card is open, and only your browser can read yours. Break the seal to see who you give to."
        art={
          <ArchFrame closed className={s.card}>
            <Seal size={112} broken={broken} onBreak={who ? breakSeal : undefined} label="Break the seal" />
            <p className={s.cardLine}>{who ? "Tap the seal" : "Reading your card…"}</p>
          </ArchFrame>
        }
        artFirst
        foot={
          <Button onClick={breakSeal} disabled={!who || broken} busy={who ? undefined : "Reading your card…"}>
            Break the seal
          </Button>
        }
      />
    );

  return (
    <Screen
      layout="split"
      corner={<Corner />}
      eyebrow="Practice · draw day"
      art={
        <ArchFrame className={s.card}>
          <p className={s.cardEyebrow}>You give to</p>
          <p className={s.cardName}>{who.name}</p>
          <p className={s.cardLine}>In a real round, keep it to yourself.</p>
        </ArchFrame>
      }
      artFirst
      title={<span className="visually-hidden">You give to {who.name}</span>}
      foot={
        <Button onClick={skip} busy={busy ? "The guests are guessing…" : undefined}>
          Skip to exchange day
        </Button>
      }
    >
      <div className={s.stack}>
        <Panel label="Their wish">{who.wish ? <p className={s.wish}>{who.wish}</p> : <p className={s.rules}>No wish this time. Surprise them.</p>}</Panel>
        <Small>In a real round, exchange day is days away. Then you guess who your {words.giver} was, until reveal night.</Small>
      </div>
    </Screen>
  );
}

/** Exchange day: one guess at your giver, or just keep the ornament. */
function GuessStep({ game, round, words, play, next }: StepProps) {
  const me = round.members.find((m) => m.addr === game.you)!;
  const [to, setTo] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    void game.recipient().then((r) => setTo(r?.addr ?? null));
  }, [game]);
  const input = useMemo(() => game.ornament(), [game, round]);
  const faces = round.members.filter((m) => m.addr !== game.you && m.addr !== to);
  const guessed = me.guess ? round.members.find((m) => m.addr === me.guess) : undefined;
  const guesses = round.members.filter((m) => m.guess !== "").length;
  const act = (label: string, part: () => Promise<void>) => {
    setBusy(label);
    void play(part).then(() => setBusy(null));
  };
  const decided = me.keepsake !== "";

  return (
    <Screen
      layout="wide"
      corner={<Corner />}
      eyebrow="Practice · exchange day"
      title={`Who was your ${words.giver}?`}
      lede={
        guessed
          ? `You guessed ${guessed.name}. On reveal night, everyone shows their card and the circle tells.`
          : decided
            ? "You kept your ornament without guessing. On reveal night, everyone shows their card and the circle tells."
            : `In a real round, gifts change hands today. Pick one name: get it right and your ornament earns the Detective charm.`
      }
      foot={
        decided ? (
          <Button
            onClick={() => {
              game.skipToReveal();
              next("reveal");
            }}
          >
            Skip to reveal night
          </Button>
        ) : (
          <>
            <Button onClick={() => pick && act("guess", () => game.guess(pick))} disabled={!pick} busy={busy === "guess" ? "Locking it in…" : undefined}>
              Lock in my guess
            </Button>
            <Button kind="link" onClick={() => act("keep", () => game.keep())} busy={busy === "keep" ? "Making your ornament…" : undefined}>
              Skip guessing, keep my ornament
            </Button>
          </>
        )
      }
      side={
        <div className={s.stack}>
          {input ? (
            <Panel label="Your practice ornament">
              <div className={s.ornamentSide}>
                <Ornament input={input} alt="Your practice ornament" size={150} />
              </div>
            </Panel>
          ) : null}
          <Panel label="Guesses" aside={`${guesses} of 6 in`}>
            <p className={s.rules}>The guests guessed as exchange day began. In a real round, guesses are public.</p>
          </Panel>
        </div>
      }
    >
      {decided ? null : (
        <div className={s.faces} role="group" aria-label={`Who was your ${words.giver}?`}>
          {faces.map((f) => (
            <button key={f.addr} type="button" className={s.face} aria-pressed={pick === f.addr} onClick={() => setPick(f.addr)}>
              <span className={s.faceCard} aria-hidden="true">
                {f.name.slice(0, 1).toUpperCase()}
              </span>
              <span className={s.faceName}>{f.name}</span>
            </button>
          ))}
        </div>
      )}
    </Screen>
  );
}

/** Reveal night: your card, then the guests', one by one round the ring. */
function RevealStep({ game, round, words, play, next }: StepProps) {
  const [busy, setBusy] = useState(false);
  const me = round.members.find((m) => m.addr === game.you)!;
  const r = revealsOf(round);
  const guessed = me.guess ? round.members.find((m) => m.addr === me.guess) : undefined;
  const go = () => {
    setBusy(true);
    void play(async () => {
      await game.reveal();
      await beat(700);
      await game.guestsReveal(() => beat(650));
      await beat(900);
      next("end");
    });
  };
  return (
    <Screen
      layout="split"
      corner={<Corner />}
      eyebrow="Practice · reveal night"
      title={`${words.yourGiver} is one tap away`}
      lede={`Reveal your card and the circle shows who gave to you. ${guessed ? `You guessed ${guessed.name}.` : "You didn't guess this time."}`}
      art={<Circle slots={slotsOf(round, game.you)} first={me.card >= 0 ? me.card : 0} label={`The circle: ${r.revealed} of ${r.total} cards revealed`} />}
      foot={
        <Button onClick={go} busy={busy ? (me.card < 0 ? "Revealing your card…" : `${r.revealed} of ${r.total} revealed`) : undefined}>
          Reveal my card
        </Button>
      }
    >
      <p className={s.status} aria-live="polite">
        {r.revealed === 0 ? "Nobody has revealed yet." : `${r.revealed} of ${r.total} cards revealed.`}
      </p>
    </Screen>
  );
}

/** The end: who you gave to, who gave to you, the charms and the practice ornament. */
function End({ game, round, words, from, link, onAgain }: StepProps) {
  const [sheet, setSheet] = useState(false);
  const me = round.members.find((m) => m.addr === game.you)!;
  const { santa, to } = pairOf(round, game.you);
  const input = useMemo(() => game.ornament(), [game, round]);
  const detective = isDetective(round, game.you);
  const guessed = me.guess ? round.members.find((m) => m.addr === me.guess) : undefined;
  const ghost = to !== null && to.guess !== "" && to.guess !== game.you;
  const slots = slotsOf(round, game.you);
  const charms: string[] = [];
  if (detective) charms.push(`Detective · you named your ${words.giver}`);
  if (ghost && to) charms.push(`Ghost · ${to.name} didn't guess you`);
  const real = from ? `/r/${from}${link ? `#k=${link}` : ""}` : null;

  return (
    <Screen
      layout="split"
      corner={<Corner />}
      eyebrow="Practice · done"
      title="That's the whole draw"
      lede={`In a real round, these are days apart: you break the seal on draw day, guess after exchange day, and learn your ${words.giver} on reveal night. Only you ever see who you give to.`}
      art={
        <div className={p.keepsake}>
          <Ornament input={input ?? undefined} alt="Your practice ornament" size={220} plinth />
          <p className={p.caption}>Practice ornament · not a keepsake</p>
        </div>
      }
      artFirst
      foot={
        <>
          {real ? <Button onClick={() => navigate(real)}>Join the real draw</Button> : null}
          <Button kind={real ? "secondary" : "primary"} onClick={() => navigate("/new")}>
            Start a hat
          </Button>
          <Button kind="link" onClick={onAgain}>
            Practise again
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        <ArchFrame className={p.result}>
          <p className={p.resultEyebrow}>You gave to</p>
          <p className={p.resultName}>{to?.name ?? "…"}</p>
          <p className={p.resultEyebrow}>{words.yourGiver} was</p>
          <p className={p.resultSmall}>{santa?.name ?? "…"}</p>
        </ArchFrame>
        {charms.length ? (
          <ul className={s.charms}>
            {charms.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : null}
        {detective ? null : <Small>{guessed ? `You guessed ${guessed.name}.` : "You didn't guess this time."}</Small>}
        <Button kind="secondary" small onClick={() => setSheet(true)}>
          See the whole circle
        </Button>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="The whole circle">
        <CircleList slots={slots} />
      </Sheet>
    </Screen>
  );
}
