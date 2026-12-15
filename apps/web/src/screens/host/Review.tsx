// The last step of `/new`: the invitation as guests will get it, who it goes
// to, what it costs, and the two approvals that send it. A step the wallet has
// sent is followed until a block holds it, and one this page lost track of is
// looked for first, so nothing is sent twice by mistake.
import type { DesignsView } from "@blind-hat/chain";
import { type Earlier, RELAY_FEE, Unconfirmed, earlierHat, earlierInvitations, flows, gnot, keptLinks, linkKeyHex, linkUrl, potPreview, sentResult, stoppedSince } from "@blind-hat/client";
import { designs } from "@blind-hat/ornament";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { asProblem } from "../../app/services.ts";
import { useJob, useRead, useServices, useWallet } from "../../app/context.tsx";
import { type Draft, type DraftStep, type SentStep, invitees, newRoundOf, parseGnot, peopleOf, rulesOf } from "../../app/draft.ts";
import { shortAddress } from "../../app/stage.ts";
import { Button } from "../../ui/parts/Button.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Ornament } from "../../ui/parts/Ornament.tsx";
import { Notice, Small } from "../../ui/parts/Panel.tsx";
import { Paper } from "../../ui/parts/Paper.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { DATE_LABELS, problemWords } from "../../ui/words.ts";
import { WalletCorner } from "../WalletCorner.tsx";
import { designOf, previewInput, useHostName } from "./HostBits.tsx";
import h from "./host.module.css";
import s from "./review.module.css";

export interface Made {
  id: number;
  links: string[];
  wallets: number;
}

export interface ReviewProps {
  d: Draft;
  list: DesignsView;
  now: number;
  eyebrow: string;
  /** Opens an earlier step to change something. */
  onEdit: (step: DraftStep) => void;
  made: number | null;
  setMade: (id: number) => void;
  sent: SentStep | null;
  setSent: (s: SentStep | null) => void;
  onMade: (m: Made) => void;
}

/** People named one by one before the rest are counted. */
const SHOWN = 11;
const LOOK_AGAIN_MS = 4_000;
/** Blocks after which a transaction nobody has seen is taken for lost. */
const LOST_AFTER = 40;

type Follow = "looking" | "lost";

/** Follows a sent step until a block holds it. `onLanded` gets a round's number, or null for the invitations. */
function useFollow(sent: SentStep | null, active: boolean, onLanded: (id: number | null) => void, onRefused: (e: unknown) => void): Follow {
  const sv = useServices();
  const [state, setState] = useState<Follow>("looking");
  const on = useRef({ onLanded, onRefused });
  on.current = { onLanded, onRefused };
  useEffect(() => {
    if (!sent || !active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    setState("looking");
    const look = async () => {
      try {
        const res = await sentResult(sv.rpc, sent.hash, sv.cfg.realm);
        if (!live) return;
        if (res) return on.current.onLanded(sent.what === "round" ? flows.roundIdOf(res) : null);
        const { height } = await sv.reads.latest();
        if (live) setState(height > sent.height + LOST_AFTER ? "lost" : "looking");
      } catch (e) {
        const p = asProblem(e);
        // A network that does not answer says nothing about the step.
        if (live && p.kind === "refused") return on.current.onRefused(p);
      }
      if (live) timer = setTimeout(() => void look(), LOOK_AGAIN_MS);
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [sv, sent, active]);
  return state;
}

export function Review({ d, list, now, eyebrow, onEdit, made, setMade, sent, setSent, onMade }: ReviewProps) {
  const sv = useServices();
  const w = useWallet();
  const host = useHostName();
  const job = useJob<Made>();
  const [refused, setRefused] = useState<unknown>(null);
  const people = peopleOf(d, w.address);
  const wallets = invitees(d, w.address);
  const others = wallets.filter((a) => a !== w.address);
  const plan = potPreview({ members: people, starter: parseGnot(d.starter) ?? 0n, links: d.links, relayFee: RELAY_FEE, detective: d.reveal ? (parseGnot(d.detective) ?? 0n) : 0n });
  const prize = plan.total - plan.gasPot;
  const balance = useRead(w.address ? `balance:${w.address}` : null, () => sv.reads.balance(w.address!));
  // A local chain only makes blocks when something is sent, so it would always look stopped.
  const stopped = useRead(sv.cfg.chainId === "dev" ? null : `stopped:${Math.floor(now / 60)}`, () => stoppedSince(sv.rpc)).value;

  const running = job.state === "running";
  const follow = useFollow(
    sent,
    !running,
    (id) => {
      job.reset();
      setSent(null);
      if (id === null) {
        void openLinks(made!).then((links) => onMade({ id: made!, links, wallets: others.length }));
        return;
      }
      if (w.address) void sv.reads.remember(w.address, id);
      setMade(id);
    },
    (e) => {
      job.reset();
      setSent(null);
      setRefused(e);
    },
  );

  // The links this browser made that the round knows, read back because the send did not stay to hand them over.
  const openLinks = async (id: number): Promise<string[]> => {
    try {
      const [keys, r] = await Promise.all([keptLinks(sv.vault, sv.cfg.chainId, sv.cfg.realm, id), sv.reads.round(id)]);
      const open = new Set(r.links.filter((l) => l.state === "open").map((l) => l.key));
      return keys.filter((k) => open.has(linkKeyHex(k))).map((k) => linkUrl(location.origin, id, k));
    } catch {
      toast("Your links couldn't be read. Find them in the host room.");
      return [];
    }
  };

  const next = newRoundOf(d, plan.gasPot);
  const earlier = (id: number | null): Promise<Earlier | null> => (id === null ? earlierHat(sv.reads, w.address!, next) : earlierInvitations(sv.reads, w.address!, id));

  // Picks up a step this page doesn't know was sent: from another tab, or before a reload lost it.
  const minute = Math.floor(now / 60);
  const idle = sent === null && !running;
  const lookFor = useRef(earlier);
  lookFor.current = earlier;
  const pickUp = useRef<(f: Earlier, height: number) => void>(() => {});
  pickUp.current = (f, height) => {
    job.reset();
    setRefused(null);
    if (f.state === "queued") return setSent({ what: made === null ? "round" : "invitations", hash: f.hash, height });
    void sv.reads.remember(w.address!, f.id);
    setMade(f.id);
    if (f.invited) void openLinks(f.id).then((links) => onMade({ id: f.id, links, wallets: others.length }));
  };
  useEffect(() => {
    if (!idle || !w.address) return;
    let live = true;
    void (async () => {
      const { height } = await sv.reads.latest();
      const found = await lookFor.current(made);
      if (live && found) pickUp.current(found, height);
    })().catch(() => {
      // Asked again in a minute, and always before anything is sent.
    });
    return () => {
      live = false;
    };
  }, [sv, w.address, idle, made, minute]);

  const send = () => {
    setRefused(null);
    void job
      .run(async (p) => {
        const app = sv.app();
        const { height } = await sv.reads.latest();
        const step = async <T,>(what: SentStep["what"], go: (onSent: (hash: string) => void) => Promise<T>): Promise<T> => {
          try {
            const out = await go((hash) => setSent({ what, hash, height }));
            setSent(null);
            return out;
          } catch (e) {
            if (!(e instanceof Unconfirmed)) setSent(null);
            throw e;
          }
        };
        let id = made;
        p({ step: "Checking it wasn't sent before" });
        const found = await earlier(id);
        if (found?.state === "queued") {
          setSent({ what: id === null ? "round" : "invitations", hash: found.hash, height });
          throw new Unconfirmed(found.hash);
        }
        if (found) {
          id = found.id;
          await sv.reads.remember(app.wallet.address, id);
          setMade(id);
          if (found.invited) return { id, links: await openLinks(id), wallets: others.length };
        }
        if (id === null) {
          p({ step: "Making the hat" });
          id = (await step("round", (onSent) => flows.createRound(app, next, onSent))).id;
          setMade(id);
        }
        p({ step: "Sending the invitations" });
        const round = id;
        const inv = await step("invitations", (onSent) => flows.invite(app, round, wallets, d.links, location.origin, onSent));
        // The host joins on their own page, so the count is of the people they invited.
        return { id: round, links: inv.links, wallets: others.length };
      })
      .then((m) => m && onMade(m));
  };

  const connect = () => void sv.connectAdena().catch((e: unknown) => toast(problemWords(e)));

  const waiting = sent !== null && !running;
  const locked = running || made !== null || sent !== null;
  const ready = w.status === "ready";
  const short = made === null && balance.value !== null && balance.value < plan.total;
  const error = refused ?? (job.state === "failed" && !(job.error instanceof Unconfirmed) ? job.error : null);
  const at = made === null ? 0 : 1;

  const notice = waiting ? (
    follow === "lost" ? (
      <Notice title="It never reached a block">The network moved on without it, so nothing left your wallet. You can send it again.</Notice>
    ) : (
      <Notice title="Sent, waiting for the network">
        {stopped ? "The network stopped before taking it in. " : ""}
        This page keeps looking and carries on when it lands. No need to approve it again.
      </Notice>
    )
  ) : stopped && !running ? (
    <Notice title="The network has stopped">
      No block since {dateLine(stopped, { time: true })}, so nothing can be sent yet. Your hat is kept in this tab, and this page checks again every minute.
    </Notice>
  ) : error ? (
    <Notice title={made === null ? "The hat wasn't made" : "The invitations weren't sent"}>{problemWords(error)}</Notice>
  ) : null;

  const edit = (step: DraftStep, what: string) =>
    locked ? null : (
      <button type="button" className={s.edit} onClick={() => onEdit(step)} aria-label={`Change ${what}`}>
        Change
      </button>
    );
  const dates: [string, number][] = [
    [DATE_LABELS.registerBy, d.registerBy],
    [DATE_LABELS.drawBy, d.drawBy],
    [DATE_LABELS.exchangeAt, d.exchangeAt],
    ...(d.reveal ? ([[DATE_LABELS.revealAt, d.revealAt]] as [string, number][]) : []),
  ];
  const design = designOf(d, list);
  const look = d.theme ? (designs.get(design)?.themes.find((t) => t.key === d.theme)?.name ?? d.theme) : "Surprise us";
  const steps: [string, ReactNode][] = [
    ["Make the hat", <>Sends {gnot(plan.total)} with it</>],
    ["Send the invitations", "Only the network's small fee"],
  ];

  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={eyebrow}
      title={made === null ? "Ready to send?" : "One more approval"}
      lede={made === null ? "This is what your guests will get. Once it's sent, only the dates can change." : `Hat ${made} is made and paid for. Now send the invitations.`}
      side={
        <section className={s.pay} aria-labelledby="pay">
          <h2 id="pay" className={s.payLabel}>
            {made === null ? "You pay" : "Paid"}
          </h2>
          <p className={s.total}>{gnot(plan.total)}</p>
          <dl className={s.bill}>
            <div>
              <dt>{people === 1 ? "Fees for 1 person" : `Fees for ${people} people`}</dt>
              <dd>{gnot(plan.gasPot)}</dd>
            </div>
            <div>
              <dt>Detective prize</dt>
              <dd>{prize > 0n ? gnot(prize) : "None"}</dd>
            </div>
          </dl>
          <Small>You can take back what isn't used when the round ends.</Small>
          <ol className={s.steps} aria-label="Approvals in your wallet">
            {steps.map(([name, note], i) => (
              <li key={name} className={i < at ? s.done : i === at ? s.next : undefined} aria-current={i === at ? "step" : undefined}>
                <span className={s.stepName}>{name}</span>
                <span className={s.stepNote}>{i < at ? "Done" : note}</span>
              </li>
            ))}
          </ol>
          {notice}
          {short ? <p className={h.problem}>Your wallet holds {gnot(balance.value!)}, less than this. Add GNOT first.</p> : null}
          {ready ? (
            <Button onClick={send} disabled={short || stopped !== null} busy={running ? `${job.progress?.step ?? "Sending"}…` : waiting && follow === "looking" ? "Waiting for the network…" : undefined}>
              {waiting || error ? "Send it again" : made === null ? "Approve in your wallet" : "Send the invitations"}
            </Button>
          ) : (
            <Button onClick={connect} busy={w.status === "connecting" ? "Connecting…" : undefined}>
              {w.status === "known" ? "Reconnect your wallet" : "Connect your wallet"}
            </Button>
          )}
          {locked ? null : (
            <Button kind="link" onClick={() => onEdit("pots")}>
              Back to fees and prize
            </Button>
          )}
        </section>
      }
    >
      <div className={s.sheet}>
        <Paper className={s.letter}>
          <p className={s.by}>{host} invites you to</p>
          <h2 className={s.title}>{d.title.trim()}</h2>
          {rulesOf(d) ? <p className={s.rules}>{rulesOf(d)}</p> : null}
          <dl className={s.dates} style={{ "--n": dates.length } as CSSProperties}>
            {dates.map(([label, when]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{dateLine(when)}</dd>
                <dd className={s.time}>{new Date(when * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</dd>
              </div>
            ))}
          </dl>
        </Paper>
        {edit("round", "the round and its dates")}
      </div>

      <div className={s.pair}>
        <section>
          <div className={s.head}>
            <h2>{people === 1 ? "1 person" : `${people} people`}</h2>
            {edit("people", "who is invited")}
          </div>
          <ul className={s.people}>
            {wallets.length > others.length ? <li className={s.slip}>You</li> : null}
            {others.slice(0, SHOWN).map((a) => (
              <li key={a} className={s.slip} title={a}>
                {shortAddress(a)}
              </li>
            ))}
            {others.length > SHOWN ? <li className={s.more}>and {others.length - SHOWN} more</li> : null}
            {d.links ? <li className={s.linkSlip}>{d.links === 1 ? "1 link to share" : `${d.links} links to share`}</li> : null}
          </ul>
        </section>
        <section>
          <div className={s.head}>
            <h2>The keepsake</h2>
            {edit("round", "the look")}
          </div>
          <div className={s.look}>
            {d.theme ? (
              <Ornament input={previewInput(design, d.occasion, d.theme)} alt="" size={72} />
            ) : (
              <span className={h.surprise} aria-hidden>
                ?
              </span>
            )}
            <p>
              <strong>{look}</strong>
              <span>{d.theme ? "Everyone gets their own in this look." : "The draw picks the look."}</span>
            </p>
          </div>
        </section>
      </div>
    </Screen>
  );
}
