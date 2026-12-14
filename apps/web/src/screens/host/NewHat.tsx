// `/new`: the host starts a hat. Four steps on one route (the round, people,
// fees and prize, review), then sending and the links to share.
import type { DesignsView } from "@blind-hat/chain";
import { designs } from "@blind-hat/ornament";
import { LIMITS, RELAY_FEE, flows, gnot, potPreview, redrawRiskLine, shareText } from "@blind-hat/client";
import { useEffect, useState } from "react";
import { useJob, useNow, useRead, useRound, useServices, useWallet } from "../../app/context.tsx";
import {
  type Draft,
  type DraftStep,
  datesProblem,
  draftFrom,
  draftProblem,
  invitees,
  newDraft,
  newRoundOf,
  parseGnot,
  peopleOf,
  readSaved,
  rulesOf,
  walletsOf,
} from "../../app/draft.ts";
import { Link, navigate } from "../../app/route.tsx";
import { Paper } from "../../ui/parts/Paper.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Details, Notice, Panel, Small } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { aboutGnot, occasionWords, problemWords } from "../../ui/words.ts";
import { CalendarButton } from "../round/RoundBits.tsx";
import { WalletCorner } from "../WalletCorner.tsx";
import { DateList, Stepper, ThemePicker, copyText } from "./HostBits.tsx";
import s from "./host.module.css";

type Step = DraftStep | "review";

const STEPS: Step[] = ["round", "people", "pots", "review"];
const NEXT: Record<Step, string> = { round: "Next: people", people: "Next: fees and prize", pots: "Next: review", review: "" };

export function NewHat({ from }: { from: number | null }) {
  const sv = useServices();
  const now = useNow(60_000);
  const me = useWallet().address;
  const list = useRead("designs", () => sv.reads.designs());
  const source = useRead(from ? `round:${from}` : null, () => sv.reads.round(from!));
  const key = `blindhat:draft:${from ?? "new"}`;
  const [saved] = useState(() => readSaved(stored(key)));
  const [draft, setDraft] = useState<Draft | null>(saved?.draft ?? null);
  // The round, once Create went through: trying again, even after a reload, only sends the invitations.
  const [roundId, setRoundId] = useState<number | null>(saved?.made ?? null);
  const [made, setMade] = useState<{ id: number; links: string[]; wallets: number } | null>(null);

  // The form starts once the occasions are known, and from the old round when running one again.
  // With more than one occasion the host picks: none of them is the app's default.
  useEffect(() => {
    if (draft || !list.value || (from && !source.value)) return;
    setDraft(from && source.value ? draftFrom(source.value, now, me ?? undefined) : newDraft(now, list.value.occasions.length === 1 ? list.value.occasions[0]!.key : ""));
  }, [draft, list.value, source.value, from, now, me]);

  useEffect(() => {
    if (made) store(key, null);
    else if (draft) store(key, JSON.stringify({ draft, made: roundId }));
  }, [key, draft, roundId, made]);

  if (made) return <Share {...made} />;
  if (!draft || !list.value) {
    const error = list.error ?? source.error;
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow="New hat"
        title={error ? "The form can't open yet" : "Getting the form ready…"}
        lede={error ? problemWords(error) : undefined}
        foot={error ? <Button onClick={() => (list.error ? list.again() : source.again())}>Try again</Button> : undefined}
      />
    );
  }
  return <Form draft={draft} setDraft={setDraft} list={list.value!} now={now} again={from !== null} made={roundId} setMade={setRoundId} onMade={setMade} />;
}

/** Session storage, which a locked-down browser may refuse; the form then just isn't kept. */
function stored(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Nothing to do: the draft lives only in this page.
  }
}

function Form({
  draft: d,
  setDraft,
  list,
  now,
  again,
  made,
  setMade,
  onMade,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  list: DesignsView;
  now: number;
  again: boolean;
  made: number | null;
  setMade: (id: number) => void;
  onMade: (m: { id: number; links: string[]; wallets: number }) => void;
}) {
  const sv = useServices();
  const w = useWallet();
  const [step, setStep] = useState<Step>(made === null ? "round" : "review");
  const [tried, setTried] = useState(false);
  const put = (patch: Partial<Draft>) => setDraft({ ...d, ...patch });
  const n = STEPS.indexOf(step) + 1;
  const eyebrow = `${again ? "Run it again" : "New hat"} · ${n} of ${STEPS.length}`;
  const problem = step === "review" ? null : draftProblem(d, step, now, w.address, sv.cfg.timing);

  const go = (to: Step) => {
    setTried(false);
    setStep(to);
  };
  const next = () => {
    if (problem) return setTried(true);
    go(STEPS[n]!);
  };
  const foot =
    step === "review" ? null : (
      <>
        {tried && problem && !(step === "round" && problem === datesProblem(d, now, sv.cfg.timing)) ? <p className={s.problem} role="alert">{problem}</p> : null}
        <Button onClick={next}>{NEXT[step]}</Button>
        {n > 1 ? (
          <Button kind="secondary" onClick={() => go(STEPS[n - 2]!)}>
            Back
          </Button>
        ) : null}
      </>
    );

  if (step === "round") return <RoundStep d={d} put={put} list={list} eyebrow={eyebrow} foot={foot} dates={datesProblem(d, now, sv.cfg.timing)} />;
  if (step === "people") return <PeopleStep d={d} put={put} eyebrow={eyebrow} foot={foot} />;
  if (step === "pots") return <PotsStep d={d} put={put} eyebrow={eyebrow} foot={foot} />;
  return <Review d={d} list={list} eyebrow={eyebrow} onBack={() => go("pots")} made={made} setMade={setMade} onMade={onMade} />;
}

interface StepProps {
  d: Draft;
  put: (patch: Partial<Draft>) => void;
  eyebrow: string;
  foot: React.ReactNode;
}

const designOf = (d: Draft, list: DesignsView): string => d.design || list.occasions.find((o) => o.key === d.occasion)?.default || "";

/** The host's name as guests will read it on the invitation. */
function useHostName(): string {
  const sv = useServices();
  const w = useWallet();
  const p = useRead(w.address ? `wallet:${w.address}` : null, () => sv.reads.wallet(w.address!));
  return p.value?.nickname || "The host";
}

function RoundStep({ d, put, list, eyebrow, foot, dates }: StepProps & { list: DesignsView; dates: string | null }) {
  const host = useHostName();
  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={eyebrow}
      title="Start a hat"
      lede="The round, its dates and its look. You can move the dates later until you start the draw."
      foot={foot}
      side={
        <Panel label="The invitation will read">
          <Paper className={s.invite}>
            <p className={s.inviteBy}>{host} invites you to</p>
            <p className={s.inviteTitle}>{d.title.trim() || "Your round's name"}</p>
          </Paper>
          <Small center>Names in by {dateLine(d.registerBy, { time: true })}</Small>
        </Panel>
      }
    >
      <div className={s.stack}>
        <fieldset className={s.group}>
          <legend className={s.legend}>Occasion</legend>
          <div className={s.segments} role="radiogroup" aria-label="Occasion">
            {list.occasions.map((o) => (
              <button key={o.key} type="button" role="radio" aria-checked={d.occasion === o.key} className={s.segment} onClick={() => put({ occasion: o.key, design: "", theme: "" })}>
                {o.label}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label="Name" value={d.title} onChange={(title) => put({ title })} maxBytes={LIMITS.title} isPublic="Anyone can read the round's name" placeholder="Office gift swap" />
        <div className={s.pair}>
          <Field label="Budget" value={d.budget} onChange={(budget) => put({ budget })} placeholder="Up to 200" hint="Optional. It sits at the top of the rules." />
          <label className={s.switch}>
            <span>
              <span className={s.legend}>Reveal night</span>
              <br />
              <span className={s.small}>Guess who gave to you, then see the whole circle</span>
            </span>
            <input type="checkbox" checked={d.reveal} onChange={(e) => put({ reveal: e.target.checked })} />
          </label>
        </div>
        <Field label="House rules" value={d.rules} onChange={(rules) => put({ rules })} rows={3} maxBytes={LIMITS.rules - (d.budget.trim() ? new TextEncoder().encode(`Budget: ${d.budget.trim()}\n`).length : 0)} isPublic="Anyone can read the rules" placeholder="Wrap it, bring it on exchange day, keep it a secret." />
        <fieldset className={s.group}>
          <legend className={s.legend}>Dates</legend>
          <DateList
            rows={[
              { which: "registerBy", value: d.registerBy, hint: "After this, nobody new can join." },
              { which: "drawBy", value: d.drawBy, hint: "After you start, each person opens their card by then." },
              { which: "exchangeAt", value: d.exchangeAt, hint: "The day you hand over the gifts." },
              ...(d.reveal ? [{ which: "revealAt" as const, value: d.revealAt, hint: "Guesses run from exchange day until then." }] : []),
            ]}
            onChange={(which, at) => put({ [which]: at })}
          />
          {dates ? (
            <p className={s.problem} role="status">
              {dates}
            </p>
          ) : null}
        </fieldset>
        {d.occasion ? <ThemePicker design={designOf(d, list)} occasion={d.occasion} value={d.theme} onChange={(theme) => put({ theme })} /> : null}
      </div>
    </Screen>
  );
}

function PeopleStep({ d, put, eyebrow, foot }: StepProps) {
  const w = useWallet();
  const wallets = walletsOf(d.wallets);
  const people = peopleOf(d, w.address);
  const byWallet = invitees(d, w.address).length;
  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={eyebrow}
      title="Who goes in the hat?"
      lede="Invite wallets you know, and make links for people without one yet. You approve each person who comes by link."
      foot={foot}
      side={
        <Panel label="So far">
          <p className={s.big}>{people === 1 ? "1 person" : `${people} people`}</p>
          <Small>
            {byWallet} by wallet, {d.links} by link
          </Small>
        </Panel>
      }
    >
      <div className={s.stack}>
        <Field
          label="Invite by wallet address"
          value={d.wallets}
          onChange={(wallets) => put({ wallets })}
          rows={5}
          spellCheck={false}
          address
          placeholder="g1…"
          hint={
            d.wallets.trim()
              ? `${wallets.valid.length} ${wallets.valid.length === 1 ? "address" : "addresses"}${wallets.bad.length ? `, ${wallets.bad.length} not recognised` : ", all valid"}. These people can join straight away.`
              : "Paste one address per line. These people can join straight away."
          }
          isPublic="Invited wallets are public"
        />
        <label className={s.switch}>
          <span>Put me in the hat too{w.address ? "" : " (once your wallet is connected)"}</span>
          <input type="checkbox" checked={d.me} onChange={(e) => put({ me: e.target.checked })} />
        </label>
        <Stepper label="Single-use links" value={d.links} onChange={(links) => put({ links })} max={50} hint="Each link lets one person ask to join." />
        <Panel label="If someone doesn't open">
          <p className={s.message}>{redrawRiskLine(Math.max(people, LIMITS.minMembers))}</p>
          <Small>A missed card means drawing again without them. Reminders keep it rare.</Small>
        </Panel>
      </div>
    </Screen>
  );
}

function PotsStep({ d, put, eyebrow, foot }: StepProps) {
  const w = useWallet();
  const people = peopleOf(d, w.address);
  const starter = parseGnot(d.starter);
  const detective = d.reveal ? parseGnot(d.detective) : 0n;
  const plan = potPreview({ members: people, starter: starter ?? 0n, links: d.links, relayFee: RELAY_FEE, detective: detective ?? 0n });
  const giver = occasionWords(d.occasion).giver;
  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={eyebrow}
      title="What the round pays for"
      lede="Your round pays everyone's fees, so nobody needs GNOT to play. A prize for good guessers is up to you."
      foot={foot}
      side={
        <Panel label="You send with the round">
          <p className={s.big}>{gnot(plan.total)}</p>
          <Small>What isn't used comes back to you when the round ends.</Small>
        </Panel>
      }
    >
      <div className={s.stack}>
        <Panel label="Fees for everyone" aside={gnot(plan.gasPot)}>
          <div className={s.tight}>
            <Field label="Per person" value={d.starter} onChange={(v) => put({ starter: v })} inputMode="decimal" hint="GNOT sent to each person when they are invited or approved. 0.5 covers a person's steps in groups up to 100." />
            {d.links ? <Small>Plus {gnot(RELAY_FEE)} for each of {d.links} links, to send a request for someone whose wallet is empty.</Small> : null}
          </div>
        </Panel>
        {d.reveal ? (
          <Panel label="Detective prize" aside={detective ? gnot(detective) : "None"}>
            <div className={s.tight}>
              <Field label="Prize" value={d.detective} onChange={(v) => put({ detective: v })} inputMode="decimal" placeholder="0" hint={`Optional. Split among everyone who guesses their ${giver} right, a week after reveal night.`} />
              {detective ? (
                <dl className={s.shares}>
                  {plan.shares.map((x) => (
                    <div key={x.winners}>
                      <dt>{x.winners === people ? "Everyone right" : x.winners === 1 ? "One right" : `${x.winners} right`}</dt>
                      <dd>{aboutGnot(x.each)} each</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          </Panel>
        ) : (
          <Small>With no reveal night there are no guesses, so no Detective prize.</Small>
        )}
      </div>
    </Screen>
  );
}

function Review({
  d,
  list,
  eyebrow,
  onBack,
  made,
  setMade,
  onMade,
}: {
  d: Draft;
  list: DesignsView;
  eyebrow: string;
  onBack: () => void;
  made: number | null;
  setMade: (id: number) => void;
  onMade: (m: { id: number; links: string[]; wallets: number }) => void;
}) {
  const sv = useServices();
  const w = useWallet();
  const job = useJob<{ id: number; links: string[]; wallets: number }>();
  const people = peopleOf(d, w.address);
  const list2 = invitees(d, w.address);
  const plan = potPreview({ members: people, starter: parseGnot(d.starter) ?? 0n, links: d.links, relayFee: RELAY_FEE, detective: d.reveal ? (parseGnot(d.detective) ?? 0n) : 0n });
  const balance = useRead(w.address ? `balance:${w.address}` : null, () => sv.reads.balance(w.address!));
  const look = d.theme ? (designs.get(designOf(d, list))?.themes.find((t) => t.key === d.theme)?.name ?? d.theme) : "Surprise us";
  const occasion = list.occasions.find((o) => o.key === d.occasion)?.label ?? d.occasion;
  const short = balance.value !== null && balance.value < plan.total;

  const send = () =>
    void job
      .run(async (p) => {
        const app = sv.app();
        let id = made;
        if (id === null) {
          p({ step: "Making the round" });
          id = (await flows.createRound(app, newRoundOf(d, plan.gasPot))).id;
          setMade(id);
        }
        p({ step: "Sending the invitations" });
        const inv = await flows.invite(app, id, list2, d.links, location.origin);
        // The host joins on their own page, so the count is of the people they invited.
        return { id, links: inv.links, wallets: list2.filter((a) => a !== w.address).length };
      })
      .then((m) => m && onMade(m));

  const ready = w.status === "ready";
  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={eyebrow}
      title="Ready to send"
      lede="Check it once. Dates can move later until the draw starts; the rest is set."
      foot={
        <>
          {job.state === "failed" ? (
            <Notice title={made ? `Hat ${made} is made, but the invitations weren't sent` : "Nothing was sent"}>{problemWords(job.error)}</Notice>
          ) : made !== null && job.state !== "running" ? (
            <Notice title={`Hat ${made} is made`}>The invitations aren't sent yet.</Notice>
          ) : null}
          {ready ? (
            <Button onClick={send} busy={job.state === "running" ? `${job.progress?.step ?? "Sending"}…` : undefined}>
              {made !== null ? "Send the invitations" : job.state === "failed" ? "Try again" : "Approve in your wallet"}
            </Button>
          ) : (
            <Small>Connect your wallet at the top of the page to send the round.</Small>
          )}
          <Button kind="secondary" onClick={onBack} disabled={job.state === "running" || made !== null}>
            Back
          </Button>
        </>
      }
      side={
        <Panel label="Your wallet will ask you to send">
          <p className={s.big}>{gnot(plan.total)}</p>
          <Small>
            {made === null ? "Two approvals: the first makes the round and sends the fees and prize with it, the second sends the invitations." : "One more approval sends the invitations."}
          </Small>
          {short ? <p className={s.problem}>Your wallet holds {gnot(balance.value!)}, less than this. Add GNOT first.</p> : null}
        </Panel>
      }
    >
      <Panel>
        <Details
          rows={[
            ["Name", d.title.trim()],
            ["Occasion", occasion],
            ...(rulesOf(d) ? ([["Rules", <span className={s.message}>{rulesOf(d)}</span>]] as [string, React.ReactNode][]) : []),
            ["Names in by", dateLine(d.registerBy, { time: true })],
            ["Open your card by", dateLine(d.drawBy, { time: true })],
            ["Exchange day", dateLine(d.exchangeAt, { time: true })],
            ["Reveal night", d.reveal ? dateLine(d.revealAt, { time: true }) : "None"],
            ["People", `${list2.length} by wallet, ${d.links} by link`],
            ["Look", look],
            ["Fees for everyone", gnot(plan.gasPot)],
            ["Detective prize", d.reveal && plan.total > plan.gasPot ? gnot(plan.total - plan.gasPot) : "None"],
          ]}
        />
      </Panel>
    </Screen>
  );
}

/** The links, each shown until it is copied, and the round's message and dates to send with them. */
function Share({ id, links, wallets }: { id: number; links: string[]; wallets: number }) {
  const r = useRound(id).value;
  const [copied, setCopied] = useState<ReadonlySet<number>>(new Set());
  const copy = async (i: number) => {
    if (await copyText(links[i]!, `Link ${i + 1} copied. Send it to one person.`)) setCopied(new Set([...copied, i]));
  };
  const message = r ? shareText("invite", r, `${location.origin}/r/${id}`) : "";
  const lede =
    (wallets ? `The ${wallets === 1 ? "invited wallet" : `${wallets} invited wallets`} can join now. ` : "") +
    (links.length ? "Send each link to one person: each works once, and is hidden here once you copy it." : "Send them the round's page with the message below.");
  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={r?.title || `Hat ${id}`}
      title="Your hat is open"
      lede={lede}
      side={
        <div className={s.tight}>
          <Button onClick={() => navigate(`/r/${id}/host`)}>Go to the host room</Button>
          {r ? <CalendarButton round={r} /> : null}
          {links.length ? <Small>Lost a link? Copy it again from the host room while nobody has used it, or make new ones there.</Small> : null}
        </div>
      }
    >
      <div className={s.stack}>
        {links.length ? (
          <Panel label="Links">
            <ul className={s.list}>
              {links.map((url, i) => (
                <li key={url} className={s.item}>
                  <span className={s.who}>
                    <span className={s.legend}>Link {i + 1}</span>
                    <span className={s.url}>{copied.has(i) ? "Copied. Hidden now." : `${url.slice(0, url.indexOf("#k=") + 7)}…`}</span>
                  </span>
                  <Button kind="secondary" small disabled={copied.has(i)} onClick={() => void copy(i)}>
                    {copied.has(i) ? "Copied" : "Copy"}
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel label="A message to send with them">
          <p className={s.message}>{message || "…"}</p>
          <div>
            <Button kind="secondary" small disabled={!message} onClick={() => void copyText(message, "Message copied.")}>
              Copy the message
            </Button>
          </div>
        </Panel>
        <Small>
          The round's page is <Link to={`/r/${id}`}>{`${location.host}/r/${id}`}</Link>. Anyone can see it; only invited people can join.
        </Small>
      </div>
    </Screen>
  );
}
