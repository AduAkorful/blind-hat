// The host room: who is in, requests, taking someone out, Start, and later
// the draw, a redraw, the end of the round and running it again. The realm
// decides every step; this shows the host what they can do and why not.
import type { RoundView } from "@blind-hat/chain";
import { type RoundChecks, flows, gnot, isDetective, keptLinks, linkKeyHex, linkUrl, startProblem } from "@blind-hat/client";
import { type ReactNode, useState } from "react";
import { useNow, useRead, useRound, useServices, useWallet } from "../../app/context.tsx";
import { redrawDefault, walletsOf } from "../../app/draft.ts";
import { Link, navigate } from "../../app/route.tsx";
import { activeOf, memberOf, opensOf, revealsOf, seatsOf, shortAddress } from "../../app/stage.ts";
import { Circle, CircleList } from "../../ui/parts/Circle.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { DealtTable } from "../../ui/parts/DealtTable.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Dots, Notice, Panel, Small } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Sheet } from "../../ui/parts/Sheet.tsx";
import { occasionWords, problemWords } from "../../ui/words.ts";
import { CalendarButton, HatNotice, RoundDates, eyebrowOf } from "../round/RoundBits.tsx";
import { slotsOf } from "../round/Exchange.tsx";
import type { RoundProps } from "../round/shared.ts";
import { WalletCorner } from "../WalletCorner.tsx";
import { DateField, type DateKey, Stepper, copyText, useAct } from "./HostBits.tsx";
import s from "./host.module.css";

/** `/r/<id>/host`: the room, for the round's host only. */
export function HostScreen({ id }: { id: number }) {
  const r = useRound(id);
  const w = useWallet();
  const now = useNow(15_000);
  const round = r.value;
  if (!round)
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow={`Hat ${id}`}
        title={r.error ? "This hat can't be shown" : "Opening the host room…"}
        lede={r.error ? problemWords(r.error) : undefined}
        foot={r.error ? <Link to="/">Back to the start</Link> : undefined}
      />
    );
  if (w.address !== round.host)
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow={eyebrowOf(round)}
        title="This room is the host's"
        lede={w.status === "ready" ? "The wallet you connected didn't make this round." : "Connect the wallet that made this round to open its host room."}
        foot={<Link to={`/r/${id}`}>Go to the round's page</Link>}
      />
    );
  return <HostRoom round={round} refresh={r.refresh} now={now} words={occasionWords(round.occasion)} />;
}

/** The top bar for the host: back to their own card when they play too. */
function HostCorner({ round }: { round: RoundView }) {
  const me = useWallet().address;
  return (
    <span className={s.actions}>
      {memberOf(round, me) ? (
        <Button kind="secondary" small onClick={() => navigate(`/r/${round.id}`)}>
          Your card
        </Button>
      ) : round.startedAt === 0 && round.invited.some((i) => i.addr === me) ? (
        <Button kind="secondary" small onClick={() => navigate(`/r/${round.id}`)}>
          Put my card in
        </Button>
      ) : null}
      <WalletCorner />
    </span>
  );
}

const endOf = (r: RoundView, t: { prizeAfter: number; prizeWindow: number }): number => (r.revealAt === 0 ? r.exchangeAt : r.revealAt + t.prizeAfter + t.prizeWindow);

export function HostRoom(props: RoundProps) {
  const { round: r, now } = props;
  if (r.cancelled) return <Ended {...props} />;
  if (r.startedAt === 0) return <BeforeStart {...props} />;
  if (r.roundSeed === "") return <Drawing {...props} />;
  if (now >= (r.revealAt || r.exchangeAt)) return <Ended {...props} />;
  return <Drawn {...props} />;
}

// --- Before Start

type Confirm = { kind: "remove" | "windback"; who: string } | { kind: "cancel" } | { kind: "dates" } | { kind: "invite" } | null;

function BeforeStart({ round: r, refresh, now }: RoundProps) {
  const sv = useServices();
  const me = useWallet().address;
  const act = useAct();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const checks = useRead(`checks:${r.id}:${r.step}:${Math.floor(now / 30)}`, () => sv.reads.checks(r.id));
  const seats = seatsOf(r, me, now, checks.value as RoundChecks | null, sv.cfg.timing.checkWindow);
  const inHat = activeOf(r).filter((m) => m.joinPos >= 0).length;
  const problem = startProblem(r, now, sv.cfg.timing);
  const inviting = now <= r.registerBy;
  const pending = r.requests.filter((q) => q.status === "pending");
  const stuck = activeOf(r).filter((m) => m.asked);
  // Invited or asking people who aren't in don't stop the draw, but the host should know starting leaves them out.
  const notIn = r.invited.filter((i) => !memberOf(r, i.addr));
  const meOut = notIn.some((i) => i.addr === me);
  const others = notIn.length - (meOut ? 1 : 0) + pending.length;
  const ready =
    "Every card is in and checked." +
    (meOut ? " Your own card isn't in." : "") +
    (others ? ` ${others === 1 ? "1 person you invited or who asked isn't" : `${others} people you invited or who asked aren't`} in yet.` : "") +
    (meOut || others ? " Starting now leaves out anyone who isn't in." : " Once you start, everyone opens their card.") +
    (stuck.length ? ` ${stuck.map((m) => m.name || shortAddress(m.addr)).join(", ")} ${stuck.length === 1 ? "was" : "were"} asked to leave but ${stuck.length === 1 ? "is" : "are"} still in, and would be drawn.` : "");
  const call = (label: string, step: () => Promise<string>, msg: string) =>
    void act.run(label, step, msg).then((x) => {
      if (x === null) return;
      setConfirm(null);
      refresh();
    });

  return (
    <Screen
      layout="wide"
      corner={<HostCorner round={r} />}
      eyebrow={`Host room · ${eyebrowOf(r)}`}
      title={`${inHat} of ${seats.length} in the hat`}
      lede="Take anyone out before you start the draw. Once you start, nobody can join or be taken out."
      art={<DealtTable seats={seats} />}
      side={
        <div className={s.stack}>
          <Panel label="Start the draw">
            <div className={s.tight}>
              <p className={s.message}>{problem ? (activeOf(r).find((m) => !m.done)?.addr === me ? "Put your own card in again first, from Your card." : problemWords(problem)) : ready}</p>
              <Button disabled={!!problem} busy={act.busy === "start" ? "Starting…" : undefined} onClick={() => call("start", () => flows.start(sv.app(), r.id), "The draw has started. Everyone can open their card now.")}>
                Start the draw
              </Button>
            </div>
          </Panel>
          <RoundDates round={r} />
          <div className={s.tight}>
            <Button kind="secondary" small onClick={() => setConfirm({ kind: "dates" })}>
              Change dates
            </Button>
            <CalendarButton round={r} />
          </div>
          <Small>
            Every shuffle carries a proof. <Link to={`/r/${r.id}/check`}>Check it yourself</Link>
          </Small>
          <Button kind="link" small onClick={() => setConfirm({ kind: "cancel" })}>
            Cancel the round
          </Button>
        </div>
      }
    >
      <div className={s.stack}>
        {act.problem ? <Notice title="That didn't go through">{act.problem}</Notice> : null}
        <HatNotice round={r} />
        {r.waiting ? (
          <Panel label="Putting the hat back">
            <div className={s.tight}>
              <p className={s.message}>The hat is being put back as it was before the card that came out. The checking service usually does it within a minute; you can do it yourself.</p>
              <Button kind="secondary" small busy={act.busy === "restore" ? "Sending…" : undefined} onClick={() => call("restore", () => flows.restore(sv.app(), r.id), "The hat is back together.")}>
                Put the hat back now
              </Button>
            </div>
          </Panel>
        ) : null}
        {pending.length ? (
          <Panel label="Asking to join · by link">
            <ul className={s.list}>
              {pending.map((q) => (
                <li key={q.addr} className={s.item}>
                  <span className={s.who}>
                    <span className={s.name}>{q.name}</span>
                    <span className={s.state}>{shortAddress(q.addr)}</span>
                  </span>
                  <span className={s.actions}>
                    <Button small busy={act.busy === `approve:${q.addr}` ? "…" : undefined} onClick={() => call(`approve:${q.addr}`, () => flows.approve(sv.app(), r.id, q.addr), `${q.name} can put their name in now.`)}>
                      Approve
                    </Button>
                    <Button kind="secondary" small busy={act.busy === `decline:${q.addr}` ? "…" : undefined} onClick={() => call(`decline:${q.addr}`, () => flows.decline(sv.app(), r.id, q.addr), `${q.name} is told the request was declined.`)}>
                      Decline
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
            <Small>Approving sends {gnot(BigInt(r.starter))} for fees from the round.</Small>
          </Panel>
        ) : null}
        {stuck.length ? (
          <Panel label="Asked to leave">
            <ul className={s.list}>
              {stuck.map((m) => (
                <li key={m.addr} className={s.item}>
                  <span className={s.who}>
                    <span className={s.name}>{m.name || shortAddress(m.addr)}</span>
                    <span className={s.state}>Their card is still in. They can take it out with one tap.</span>
                  </span>
                  <Button kind="secondary" small onClick={() => setConfirm({ kind: "windback", who: m.addr })}>
                    Take it out for them
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <People round={r} onRemove={(who) => setConfirm({ kind: "remove", who })} />
        {inviting ? <Links round={r} onMore={() => setConfirm({ kind: "invite" })} /> : <Small>Names closed {dateLine(r.registerBy, { time: true })}, so no more invitations.</Small>}
      </div>
      <RemoveSheet round={r} confirm={confirm} busy={act.busy} onClose={() => setConfirm(null)} onRemove={(who) => call(`remove:${who}`, () => flows.remove(sv.app(), r.id, who), "Done. We tell them.")} onWindBack={(who) => call(`windback:${who}`, () => flows.windBack(sv.app(), r.id, who), "Their card is out. The others shuffle in again.")} />
      <CancelSheet open={confirm?.kind === "cancel"} busy={act.busy === "cancel"} onClose={() => setConfirm(null)} onCancel={() => call("cancel", () => flows.cancelRound(sv.app(), r.id), "The round is cancelled. Everyone is told.")} />
      <DatesSheet key={`${confirm?.kind === "dates"}`} round={r} now={now} open={confirm?.kind === "dates"} onClose={() => setConfirm(null)} onSaved={() => (setConfirm(null), refresh())} />
      <InviteSheet round={r} open={confirm?.kind === "invite"} onClose={() => setConfirm(null)} onSent={refresh} />
    </Screen>
  );
}

/** Everyone in the round who isn't out, with a way to take each out. */
function People({ round: r, onRemove }: { round: RoundView; onRemove: (who: string) => void }) {
  const me = useWallet().address;
  const rows: { addr: string; name: string; state: string }[] = [
    ...activeOf(r).map((m) => ({
      addr: m.addr,
      name: m.name || shortAddress(m.addr),
      state: m.asked
        ? "Asked to leave"
        : m.joinPos < 0
          ? m.addr === me
            ? "Your card needs putting in again"
            : "Putting their card in again"
          : m.owesMix
            ? m.addr === me
              ? "Your card needs shuffling again"
              : "Shuffling once more"
            : "In the hat",
    })),
    ...r.invited
      .filter((i) => !memberOf(r, i.addr))
      .map((i) => ({ addr: i.addr, name: r.requests.find((q) => q.addr === i.addr)?.name || shortAddress(i.addr), state: i.via === "link" ? "Approved, not in yet" : "Invited, not in yet" })),
  ];
  if (!rows.length) return null;
  return (
    <Panel label="People" aside={`${rows.length}`}>
      <ul className={s.list}>
        {rows.map((p) => (
          <li key={p.addr} className={s.item}>
            <span className={s.who}>
              <span className={s.name}>
                {p.name}
                {p.addr === me ? " (you)" : ""}
              </span>
              <span className={s.state}>{p.state}</span>
            </span>
            {p.state === "Asked to leave" ? null : p.addr === me && p.state !== "In the hat" ? (
              <Button small onClick={() => navigate(`/r/${r.id}`)}>
                {p.state === "Your card needs shuffling again" ? "Shuffle my card" : "Put my card in"}
              </Button>
            ) : (
              <Button kind="secondary" small onClick={() => onRemove(p.addr)} aria-label={`Take ${p.name} out`}>
                Take out
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The round's links: how many are used, the ones this browser can still copy, and making more. */
function Links({ round: r, onMore }: { round: RoundView; onMore: () => void }) {
  const sv = useServices();
  const open = r.links.filter((l) => l.state === "open");
  const kept = useRead(`links:${r.id}:${r.links.length}:${open.length}`, async () => {
    const keys = await keptLinks(sv.vault, sv.cfg.chainId, sv.cfg.realm, r.id);
    return keys.filter((k) => open.some((l) => l.key === linkKeyHex(k))).map((k) => linkUrl(location.origin, r.id, k));
  });
  return (
    <Panel label="Invitations" aside={r.links.length ? `${r.links.length - open.length} of ${r.links.length} links used` : undefined}>
      <div className={s.tight}>
        {kept.value?.length ? (
          <ul className={s.list}>
            {kept.value.map((url, i) => (
              <li key={url} className={s.item}>
                <span className={s.who}>
                  <span className={s.legend}>Unused link {i + 1}</span>
                  <span className={s.state}>Send it to one person only.</span>
                </span>
                <Button kind="secondary" small onClick={() => void copyText(url, "Link copied. Send it to one person.")}>
                  Copy
                </Button>
              </li>
            ))}
          </ul>
        ) : open.length ? (
          <Small>{open.length === 1 ? "One link is" : `${open.length} links are`} unused, but made in another browser, so they can't be copied here.</Small>
        ) : null}
        <div>
          <Button kind="secondary" small onClick={onMore}>
            Invite more people
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function RemoveSheet({
  round: r,
  confirm,
  busy,
  onClose,
  onRemove,
  onWindBack,
}: {
  round: RoundView;
  confirm: Confirm;
  busy: string | null;
  onClose: () => void;
  onRemove: (who: string) => void;
  onWindBack: (who: string) => void;
}) {
  const open = confirm?.kind === "remove" || confirm?.kind === "windback";
  const who = open ? confirm.who : "";
  const m = memberOf(r, who);
  const name = m?.name || r.requests.find((q) => q.addr === who)?.name || shortAddress(who);
  const after = m ? activeOf(r).filter((x) => x.joinPos > m.joinPos && m.joinPos >= 0).length : 0;
  const windback = confirm?.kind === "windback";
  const text = windback
    ? `${name}'s card comes out of the hat. ${after === 0 ? "Nobody joined after them, so nobody else is affected." : `${after === 1 ? "The one person" : `The ${after} people`} who joined after them put their cards in again; we tell them.`}`
    : m && m.joinPos >= 0
      ? `${name}'s card is in the hat, so we ask them to take it out: one tap for them, and nobody else shuffles again. If they don't, you can take it out for them.`
      : `${name} won't be able to join this round.`;
  return (
    <Sheet open={open} onClose={onClose} title={`Take ${name} out?`}>
      <div className={s.sheetBody}>
        <p className={s.message}>{text}</p>
        <Button busy={busy === `${windback ? "windback" : "remove"}:${who}` ? "Waiting for your wallet…" : undefined} onClick={() => (windback ? onWindBack(who) : onRemove(who))}>
          {windback ? "Take their card out" : `Take ${name} out`}
        </Button>
        <Button kind="secondary" onClick={onClose}>
          Keep {name} in
        </Button>
      </div>
    </Sheet>
  );
}

function CancelSheet({ open, busy, onClose, onCancel }: { open: boolean; busy: boolean; onClose: () => void; onCancel: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Cancel the round?">
      <div className={s.sheetBody}>
        <p className={s.message}>Cancelling ends the round for everyone, and it can't be undone. What is left of the fees and prize comes back to you when you take it back.</p>
        <Button busy={busy ? "Waiting for your wallet…" : undefined} onClick={onCancel}>
          Cancel the round
        </Button>
        <Button kind="secondary" onClick={onClose}>
          Keep it going
        </Button>
      </div>
    </Sheet>
  );
}

const KEYS: DateKey[] = ["registerBy", "drawBy", "exchangeAt", "revealAt"];

/** Dates move only later, and a date that has passed stays. Everyone is told. */
function DatesSheet({ round: r, now, open, onClose, onSaved }: { round: RoundView; now: number; open: boolean; onClose: () => void; onSaved: () => void }) {
  const sv = useServices();
  const act = useAct();
  const [d, setD] = useState({ registerBy: r.registerBy, drawBy: r.drawBy, exchangeAt: r.exchangeAt, revealAt: r.revealAt });
  const keys = KEYS.filter((k) => r[k] > 0);
  const save = () => void act.run("dates", () => flows.setDates(sv.app(), r.id, d), "Dates changed. Everyone is told.").then((x) => x !== null && onSaved());
  return (
    <Sheet open={open} onClose={onClose} title="Change dates">
      <div className={s.sheetBody}>
        <p className={s.small}>Dates can only move later, and one that has passed stays as it was.</p>
        {keys.map((k) => (
          <DateField key={k} which={k} value={d[k]} disabled={r[k] <= now} onChange={(at) => setD({ ...d, [k]: at })} />
        ))}
        {act.problem ? <p className={s.problem}>{act.problem}</p> : null}
        <Button busy={act.busy ? "Waiting for your wallet…" : undefined} onClick={save}>
          Save the dates
        </Button>
      </div>
    </Sheet>
  );
}

/** More wallets or links, while names are open. */
function InviteSheet({ round: r, open, onClose, onSent }: { round: RoundView; open: boolean; onClose: () => void; onSent: () => void }) {
  const sv = useServices();
  const act = useAct();
  const [wallets, setWallets] = useState("");
  const [links, setLinks] = useState(0);
  const [made, setMade] = useState<string[] | null>(null);
  const w = walletsOf(wallets);
  const close = () => {
    setMade(null);
    setWallets("");
    setLinks(0);
    act.clear();
    onClose();
  };
  const send = () =>
    void act.run("invite", () => flows.invite(sv.app(), r.id, w.valid, links, location.origin), "Invitations sent.").then((x) => {
      if (!x) return;
      setMade(x.links);
      onSent();
    });
  return (
    <Sheet open={open} onClose={close} title="Invite more people">
      {made ? (
        <div className={s.sheetBody}>
          <p className={s.message}>{made.length ? "Send each link to one person. They stay in the host room until someone uses them." : "The wallets can join now."}</p>
          <ul className={s.list}>
            {made.map((url, i) => (
              <li key={url} className={s.item}>
                <span className={s.legend}>New link {i + 1}</span>
                <Button kind="secondary" small onClick={() => void copyText(url, "Link copied. Send it to one person.")}>
                  Copy
                </Button>
              </li>
            ))}
          </ul>
          <Button onClick={close}>Done</Button>
        </div>
      ) : (
        <div className={s.sheetBody}>
          <Field label="Wallet addresses" value={wallets} onChange={setWallets} rows={4} spellCheck={false} address placeholder="g1…" hint={w.bad.length ? `${w.bad.length} not recognised: ${w.bad.slice(0, 2).join(", ")}` : "One per line."} />
          <Stepper label="New links" value={links} onChange={setLinks} max={50} />
          <Small>Each person gets {gnot(BigInt(r.starter))} for fees from the round when they are invited or approved.</Small>
          {act.problem ? <p className={s.problem}>{act.problem}</p> : null}
          <Button disabled={w.bad.length > 0 || (w.valid.length === 0 && links === 0)} busy={act.busy ? "Waiting for your wallet…" : undefined} onClick={send}>
            Send the invitations
          </Button>
        </div>
      )}
    </Sheet>
  );
}

// --- After Start

function Drawing({ round: r, refresh, now }: RoundProps) {
  const sv = useServices();
  const act = useAct();
  const [cancel, setCancel] = useState(false);
  const [drawBy, setDrawBy] = useState(() => redrawDefault(r, now));
  const me = useWallet().address;
  const o = opensOf(r);
  const missed = now > r.drawBy;
  // The host plays too: name them as "you" and send them to their own card.
  const mine = activeOf(r).find((m) => m.addr === me && !m.opened);
  const waiting = mine ? o.waitingFor.map((n) => (n === (mine.name || shortAddress(mine.addr)) ? "you" : n)) : o.waitingFor;
  const call = (label: string, step: () => Promise<string>, msg: string) =>
    void act.run(label, step, msg).then((x) => {
      if (x === null) return;
      setCancel(false);
      refresh();
    });
  return (
    <Screen
      layout="wide"
      corner={<HostCorner round={r} />}
      eyebrow={`Host room · ${eyebrowOf(r)}`}
      title={o.opened === o.total ? "Every card is open" : `${o.opened} of ${o.total} cards open`}
      lede={missed ? `“Open your card by” passed ${dateLine(r.drawBy, { time: true })}.` : `Everyone opens their card by ${dateLine(r.drawBy, { time: true })}. Then each person sees who they give to.`}
      art={<Dots done={o.opened} total={o.total} label={`${o.opened} of ${o.total} cards open`} />}
      side={
        <div className={s.stack}>
          <RoundDates round={r} />
          <Small>
            Every shuffle and every opened card carries a proof. <Link to={`/r/${r.id}/check`}>Check it yourself</Link>
          </Small>
          {now < r.exchangeAt ? (
            <Button kind="link" small onClick={() => setCancel(true)}>
              Cancel the round
            </Button>
          ) : null}
        </div>
      }
    >
      <div className={s.stack}>
        {act.problem ? <Notice title="That didn't go through">{act.problem}</Notice> : null}
        {mine && !missed ? (
          <Panel label="Your own card">
            <div className={s.tight}>
              <p className={s.message}>Your card is still sealed. Open it to see who you give to.</p>
              <div>
                <Button small onClick={() => navigate(`/r/${r.id}`)}>
                  Open my card
                </Button>
              </div>
            </div>
          </Panel>
        ) : null}
        {waiting.length ? (
          <Panel label={missed ? "Didn't open in time" : "Still to open"}>
            <p className={s.message}>{waiting.join(", ")}</p>
          </Panel>
        ) : null}
        {missed && o.waitingFor.length ? (
          <Panel label="Draw again without them">
            <div className={s.tight}>
              <p className={s.message}>Everyone else shuffles once more and opens again by the new date. Nobody learns anything from the first draw.</p>
              <DateField which="drawBy" value={drawBy} onChange={setDrawBy} hint={`No later than exchange day, ${dateLine(r.exchangeAt)}.`} />
              <Button busy={act.busy === "redraw" ? "Waiting for your wallet…" : undefined} onClick={() => call("redraw", () => flows.redraw(sv.app(), r.id, drawBy), "Drawing again. Everyone is told.")}>
                Draw again
              </Button>
            </div>
          </Panel>
        ) : null}
      </div>
      <CancelSheet open={cancel} busy={act.busy === "cancel"} onClose={() => setCancel(false)} onCancel={() => call("cancel", () => flows.cancelRound(sv.app(), r.id), "The round is cancelled. Everyone is told.")} />
    </Screen>
  );
}

function Drawn({ round: r, words, now }: RoundProps) {
  const g = revealsOf(r);
  const guessing = r.revealAt > 0 && now >= r.exchangeAt;
  return (
    <Screen
      layout="wide"
      corner={<HostCorner round={r} />}
      eyebrow={`Host room · ${eyebrowOf(r)}`}
      title={guessing ? "Guesses are coming in" : "Everyone has their person"}
      lede={
        guessing
          ? `Guesses run until reveal night, when everyone learns who their ${words.giver} was.`
          : r.revealAt
            ? "Gifts change hands on exchange day, then guesses run until reveal night."
            : "Gifts change hands on exchange day."
      }
      side={<RoundDates round={r} only={["exchangeAt", "revealAt"]} />}
    >
      <div className={s.stack}>
        {guessing ? (
          <Panel label="Guesses" aside={`${g.guessed} of ${g.total}`}>
            <Dots done={g.guessed} total={g.total} label={`${g.guessed} of ${g.total} have guessed`} />
          </Panel>
        ) : null}
        <Small>Nothing more to do until the round ends. What's left of the fees comes back to you then.</Small>
      </div>
    </Screen>
  );
}

// --- The end

function Ended({ round: r, refresh, now, words }: RoundProps) {
  const me = useWallet().address;
  const [circle, setCircle] = useState(false);
  const sv = useServices();
  const act = useAct();
  const left = BigInt(r.gasPot) + BigInt(r.detectivePot);
  const end = endOf(r, sv.cfg.timing);
  const canRefund = left > 0n && (r.cancelled || now >= end);
  const active = activeOf(r).length;
  const g = revealsOf(r);
  const detectives = activeOf(r).filter((m) => isDetective(r, m.addr)).length;
  const night = !r.cancelled && r.revealAt > 0;
  const slots = slotsOf(r, me);
  let body: ReactNode;
  if (left === 0n) body = <Small>Nothing is left in the round's pots.</Small>;
  else if (canRefund)
    body = (
      <div className={s.tight}>
        <p className={s.message}>{r.cancelled ? "What is left of the fees and prize." : "Fees nobody needed, and any prize nobody claimed."}</p>
        <div>
          <Button small busy={act.busy ? "Waiting for your wallet…" : undefined} onClick={() => void act.run("refund", () => flows.refund(sv.app(), r.id), "Sent back to your wallet.").then((x) => x !== null && refresh())}>
            Take it back
          </Button>
        </div>
      </div>
    );
  else body = <p className={s.message}>Winners can claim the Detective prize until {dateLine(end, { time: true })}. What's left comes back to you after that.</p>;

  return (
    <Screen
      layout="wide"
      corner={<HostCorner round={r} />}
      eyebrow={`Host room · ${eyebrowOf(r)}`}
      title={r.cancelled ? "This round is cancelled" : "That's a wrap"}
      lede={
        r.cancelled
          ? "Nobody can join or open cards any more."
          : night && g.revealed > 0
            ? `All ${active} gave and received. ${detectives === 0 ? `Nobody has named their ${words.giver} yet.` : detectives === 1 ? `1 named their ${words.giver}.` : `${detectives} named their ${words.giver}.`}`
            : `All ${active} gave and received.`
      }
      foot={
        <Button kind={canRefund ? "secondary" : "primary"} onClick={() => navigate(`/new#again=${r.id}`)}>
          Run it again
        </Button>
      }
    >
      <div className={s.stack}>
        {act.problem ? <Notice title="That didn't go through">{act.problem}</Notice> : null}
        <Panel label="Left in the round" aside={gnot(left)}>
          {body}
        </Panel>
        {night ? (
          <Panel label="The circle" aside={`${g.revealed} of ${g.total} revealed`}>
            <Circle slots={slots} label={`The circle: ${g.revealed} of ${g.total} cards revealed`} />
            <div>
              <Button kind="secondary" small onClick={() => setCircle(true)}>
                Who gave to whom
              </Button>
            </div>
          </Panel>
        ) : null}
        <Small>Run it again starts a new hat with the same people, rules and look, and new dates.</Small>
        <Link to={`/r/${r.id}/group`}>See this group's other hats</Link>
      </div>
      <Sheet open={circle} onClose={() => setCircle(false)} title="The whole circle">
        <CircleList slots={slots} />
      </Sheet>
    </Screen>
  );
}
