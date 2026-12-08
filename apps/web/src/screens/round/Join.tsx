import { LIMITS, type Registered, flows, gnot } from "@blind-hat/client";
import { useEffect, useState } from "react";
import { type Job, useJob, useRead, useServices, useWallet } from "../../app/context.tsx";
import { memberOf } from "../../app/stage.ts";
import { ArchFrame } from "../../ui/parts/ArchFrame.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Details, Notice, Panel, Small } from "../../ui/parts/Panel.tsx";
import { ProofPips } from "../../ui/parts/ProofPips.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Seal } from "../../ui/parts/Seal.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { problemWords } from "../../ui/words.ts";
import { HatNotice, RoundCorner, RoundDates, eyebrowOf } from "./RoundBits.tsx";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

const enc = new TextEncoder();
const fits = (v: string, max: number) => enc.encode(v).length <= max;

type Step = "again" | "name" | "sign" | "shuffle";

/** An invited member's way in: name and wish, letting this browser sign, then shuffling in. */
export function Join(props: RoundProps & { onRegistered: (code: string) => void }) {
  return <JoinSteps {...props} first="name" />;
}

/** A member whose card came out with someone else's: put it back, with the same name and wish. */
export function Again(props: RoundProps & { why: "wind-back" | "redraw"; onRegistered: (code: string) => void }) {
  return <JoinSteps {...props} first="again" />;
}

function JoinSteps({ round, refresh, onRegistered, first }: RoundProps & { onRegistered: (code: string) => void; first: Step }) {
  const sv = useServices();
  const w = useWallet();
  const me = memberOf(round, w.address);
  const [step, setStep] = useState<Step>(first);
  // A link joiner already gave a name when they asked.
  const [name, setName] = useState(me?.name ?? round.requests.find((q) => q.addr === w.address)?.name ?? "");
  const [wish, setWish] = useState(me?.wish ?? "");
  const profile = useRead(w.address && !me ? `wallet:${w.address}` : null, () => sv.reads.wallet(w.address!));
  useEffect(() => {
    const p = profile.value;
    if (!p) return;
    setName((n) => n || p.nickname);
    setWish((x) => x || (fits(p.wishlist, LIMITS.wish) ? p.wishlist : ""));
  }, [profile.value]);

  const afterName = () => setStep(sv.offersSigning() ? "sign" : "shuffle");

  if (step === "again")
    return (
      <Screen
        corner={<RoundCorner round={round} />}
        eyebrow={eyebrowOf(round)}
        title="Put your card in again"
        lede="Shuffle it back in. Your name and wish stay as they were."
        art={
          <ArchFrame closed className={s.card}>
            <Seal size={88} label="Your card" />
            <p className={s.cardLine}>{name || "Your card"}</p>
          </ArchFrame>
        }
        artFirst
        foot={<Button onClick={afterName}>Shuffle in again</Button>}
        side={<RoundDates round={round} only={["registerBy", "drawBy"]} />}
      >
        <HatNotice round={round} again />
      </Screen>
    );

  if (step === "name") {
    const ok = name.trim() !== "" && fits(name, LIMITS.name) && fits(wish, LIMITS.wish);
    return (
      <Screen
        corner={<RoundCorner round={round} />}
        eyebrow={eyebrowOf(round)}
        title="How should the group know you?"
        lede="Your name goes on your place card. Your wish goes to whoever draws you."
        foot={
          <Button onClick={afterName} disabled={!ok}>
            Continue
          </Button>
        }
      >
        <div className={s.stack}>
          <Field label="Your name" value={name} onChange={setName} maxBytes={LIMITS.name} isPublic="Everyone in the round sees this" autoComplete="nickname" />
          <Field
            label="A wish"
            value={wish}
            onChange={setWish}
            rows={3}
            maxBytes={LIMITS.wish}
            hint="Sizes, likes, a budget: a hint for whoever draws you. "
            isPublic="Everyone in the round can read it"
          />
        </div>
      </Screen>
    );
  }

  if (step === "sign") return <AllowSigning round={round} onDone={() => setStep("shuffle")} />;

  return <Shuffle round={round} name={name.trim()} wish={wish.trim()} refresh={refresh} onRegistered={onRegistered} onBack={() => setStep(first)} />;
}

/** One Adena approval, so later steps sign without asking each time. */
function AllowSigning({ round, onDone }: { round: RoundProps["round"]; onDone: () => void }) {
  const sv = useServices();
  const cap = useRead("signing-cap", () => sv.signingCap());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allow = async () => {
    setBusy(true);
    setError(null);
    try {
      if ((await sv.allowSigning()) === "unsupported") toast("This version of Adena can't do that, so it will ask you at each step.");
      onDone();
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
      title="Let this browser sign for you"
      lede="Shuffling in and opening your card each need a signature. Allow this browser to sign Blind Hat steps, and Adena won't ask every time."
      foot={
        <>
          <Button onClick={() => void allow()} busy={busy ? "Waiting for Adena…" : undefined}>
            Allow in Adena
          </Button>
          <Button kind="secondary" onClick={onDone} disabled={busy}>
            Not now, ask me each time
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        {error ? <Notice title="Not allowed">{error}</Notice> : null}
        <Panel>
          <Details
            rows={[
              ["Can sign", "Blind Hat steps only"],
              ["Daily limit", cap.value !== null ? gnot(cap.value) : "…"],
              ["Lasts", "Until you turn it off"],
            ]}
          />
        </Panel>
        <Small>The key stays in this browser. You can turn it off from your profile.</Small>
      </div>
    </Screen>
  );
}

/** Locks every card, adds this one, mixes and proves it, then sends it. Starts by itself. */
function Shuffle({
  round,
  name,
  wish,
  refresh,
  onRegistered,
  onBack,
}: {
  round: RoundProps["round"];
  name: string;
  wish: string;
  refresh: () => void;
  onRegistered: (code: string) => void;
  onBack: () => void;
}) {
  const sv = useServices();
  const job = useJob<Registered>();
  const go = () =>
    void job.run((p) => flows.register(sv.app(), round.id, name, wish, p)).then((res) => {
      if (!res) return;
      if (res.recoveryCode) onRegistered(res.recoveryCode);
      refresh();
    });
  useEffect(() => {
    go();
    // Runs once, when the step opens; "Try again" runs it after a failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <ShuffleView round={round} job={job} title="Shuffling your card in" onRetry={go} onBack={onBack} />;
}

/** Shuffling the hat once more after a redraw. */
export function MixAgain({ round, refresh }: RoundProps) {
  const sv = useServices();
  const job = useJob<string>();
  const go = () => void job.run((p) => flows.mix(sv.app(), round.id, p)).then((tx) => tx && refresh());
  if (job.state === "idle")
    return (
      <Screen
        corner={<RoundCorner round={round} />}
        eyebrow={eyebrowOf(round)}
        title="Shuffle in, then open once more"
        lede="The hat is being drawn again. Your card stays in; shuffle the hat once, and open your card when the draw begins."
        art={
          <ArchFrame closed className={s.card}>
            <Seal size={88} label="Your card" />
          </ArchFrame>
        }
        artFirst
        foot={<Button onClick={go}>Shuffle the hat</Button>}
        side={<RoundDates round={round} only={["drawBy", "exchangeAt"]} />}
      >
        <HatNotice round={round} />
      </Screen>
    );
  return <ShuffleView round={round} job={job} title="Shuffling the hat" onRetry={go} />;
}

function ShuffleView({
  round,
  job,
  title,
  onRetry,
  onBack,
}: {
  round: RoundProps["round"];
  job: Pick<Job<unknown>, "state" | "progress" | "error">;
  title: string;
  onRetry: () => void;
  onBack?: () => void;
}) {
  const done = job.state === "done" ? (job.progress?.total ?? 80) : (job.progress?.done ?? 0);
  return (
    <Screen
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title={job.state === "failed" ? "Your card isn't in yet" : title}
      art={<ProofPips done={done} total={job.progress?.total ?? 80} label="Proving the shuffle is fair" />}
      artFirst
      foot={
        job.state === "failed" ? (
          <>
            <Button onClick={onRetry}>Try again</Button>
            {onBack ? (
              <Button kind="secondary" onClick={onBack}>
                Back
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {job.state === "failed" ? (
        <Notice title="Nothing was sent">{problemWords(job.error)}</Notice>
      ) : (
        <div className={s.stack}>
          <p className={s.status} aria-live="polite">
            {job.progress?.step ?? "Getting ready"}
          </p>
          <Small center>Keep this page open. It takes a few seconds, longer in a big hat. Each pip is one round of proof that nobody can tell which card is whose.</Small>
        </div>
      )}
    </Screen>
  );
}

/** Shown once, right after shuffling in: the only way back to the card from another browser. */
export function RecoveryCode({ round, code, onDone }: RoundProps & { code: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast("Copied. Paste it somewhere only you can reach.");
    } catch {
      toast("This browser didn't allow copying. Select the code and copy it by hand.");
    }
  };
  const file = () => {
    const text = `Blind Hat recovery code\nRound: ${round.title || round.id}\nPage: ${location.origin}/r/${round.id}\n\n${code}\n\nThis code opens your card from any browser. Keep it to yourself.\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = `blind-hat-${round.id}-recovery.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <Screen
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title="Save your recovery code"
      lede="Your card is in. If this browser forgets it, this code opens your card anywhere. Nobody else has it, not even Blind Hat."
      foot={
        <Button onClick={onDone} disabled={!saved}>
          Continue
        </Button>
      }
    >
      <div className={s.stack}>
        <p className={s.code} aria-label="Your recovery code">
          {code}
        </p>
        <div className={s.row}>
          <Button kind="secondary" small onClick={() => void copy()}>
            Copy
          </Button>
          <Button kind="secondary" small onClick={file}>
            Save as a file
          </Button>
        </div>
        <label className={s.tick}>
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          I have saved it somewhere only I can reach
        </label>
      </div>
    </Screen>
  );
}
