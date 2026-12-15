// "Your hats" (`/hats`): the hat that needs you most on a card of its own, every
// other hat this wallet is in, and the latest keepsakes from the tree.
import { keepsakePicture, treeOf } from "@blind-hat/client";
import type { RoundView } from "@blind-hat/chain";
import { type CSSProperties, useState } from "react";
import { useRead, useNow, useServices, useWallet } from "../app/context.tsx";
import { hasGroup, hatDates, hatLine, nextStep } from "../app/hats.ts";
import { Link, navigate } from "../app/route.tsx";
import { memberOf, seatsOf } from "../app/stage.ts";
import { Button } from "../ui/parts/Button.tsx";
import { dateLine } from "../ui/parts/DateLine.tsx";
import { Ornament } from "../ui/parts/Ornament.tsx";
import { Paper } from "../ui/parts/Paper.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { toast } from "../ui/parts/Toast.tsx";
import { DATE_LABELS, problemWords } from "../ui/words.ts";
import { Hanging } from "./Hanging.tsx";
import s from "./Home.module.css";
import { NoHats } from "./NoHats.tsx";
import { WalletCorner } from "./WalletCorner.tsx";

/** `/hats`: your hats once this browser knows a wallet, otherwise a way to connect one. */
export function Hats() {
  const w = useWallet();
  return w.address ? <YourHats address={w.address} /> : <Connect />;
}

function Connect() {
  const sv = useServices();
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    try {
      await sv.connectAdena();
    } catch (e) {
      toast(problemWords(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen
      corner={<WalletCorner />}
      eyebrow="Your hats"
      title="Connect to see your hats"
      lede="Your hats are the ones your wallet hosts or plays in. Connect Adena and they show up here."
      foot={
        <>
          <Button onClick={() => void connect()} disabled={busy}>
            {busy ? "Connecting…" : "Connect Adena"}
          </Button>
          <Button kind="secondary" onClick={() => navigate("/practice")}>
            Try a practice round
          </Button>
        </>
      }
    />
  );
}

function YourHats({ address }: { address: string }) {
  const sv = useServices();
  const now = useNow(60_000);
  const rounds = useRead(`hats:${address}`, () => sv.reads.walletRoundViews(address));
  const designs = useRead("designs", () => sv.reads.designs());
  const label = (key: string): string => designs.value?.occasions.find((o) => o.key === key)?.label ?? "";

  const list = (rounds.value?.rounds ?? []).map((r) => ({ r, ...hatLine(r, address, now) }));
  // Hats that need you first, then the rest, newest first within each.
  const play = list.filter((x) => x.section === "play").sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || b.r.id - a.r.id);
  const [first, ...rest] = play;
  const done = list.filter((x) => x.section === "done").sort((a, b) => b.r.id - a.r.id);
  const tree = treeOf(address, rounds.value?.rounds ?? []);
  const failed = rounds.value?.failed ?? 0;

  const row = (x: (typeof list)[number]) => (
    <li key={x.r.id}>
      <Link to={`/r/${x.r.id}`} className={`${s.hat} ${x.needsYou ? s.needs : ""}`}>
        <HatThumb round={x.r} me={address} />
        <span className={s.hatText}>
          <span className={s.hatOccasion}>{label(x.r.occasion) || x.r.occasion}</span>
          <span className={s.rowTitle}>{x.r.title || `Hat ${x.r.id}`}</span>
          <span className={s.hatLine}>{x.line}</span>
        </span>
        <span aria-hidden className={s.chev}>
          ›
        </span>
      </Link>
      {x.section === "done" && hasGroup(x.r) ? (
        <Link to={`/r/${x.r.id}/group`} className={s.groupLink}>
          See the group
        </Link>
      ) : null}
    </li>
  );

  const serviceDown = rounds.value?.serviceDown ?? false;
  if (rounds.value && !rounds.error && list.length === 0 && failed === 0 && !serviceDown) return <NoHats address={address} />;

  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow="Your hats"
      title={first?.needsYou ? "A hat is waiting on you" : "Every hat you're in"}
      lede={play.length ? "Each one keeps its own secrets, even from the host." : "Rounds you host or joined with this wallet."}
      side={
        <>
          {tree.length ? (
            <div className={s.tree}>
              <div className={s.treeHead}>
                <p className={s.eyebrow}>Your keepsakes</p>
                <Link to="/me">See all</Link>
              </div>
              <div className={s.treeRow}>
                {tree
                  .slice(-4)
                  .reverse()
                  .map((t) => (
                    <Hanging key={t.token} round={t.round} token={t.token} name={t.name} size={64} />
                  ))}
              </div>
            </div>
          ) : null}
          <Button onClick={() => navigate("/new")}>Start a hat</Button>
          <Button kind="secondary" onClick={() => navigate("/practice")}>
            Practice round
          </Button>
          <Link to="/how" className={s.how}>
            <strong>How it works</strong>
            <span>Why nobody, not even the host, can see who drew whom.</span>
          </Link>
        </>
      }
    >
      {rounds.error ? (
        <div className={s.stack}>
          <p className={s.small}>{problemWords(rounds.error)}</p>
          <Button kind="secondary" small onClick={rounds.again}>
            Try again
          </Button>
        </div>
      ) : null}
      {rounds.loading && !rounds.value && !rounds.error ? <p className={s.small}>Reading your hats…</p> : null}
      {first ? <NextUp round={first.r} line={first.line} label={label(first.r.occasion) || first.r.occasion} me={address} now={now} /> : null}
      {rest.length ? (
        <>
          <p className={s.sectionLabel}>Also in play</p>
          <ul className={s.list}>{rest.map(row)}</ul>
        </>
      ) : null}
      {done.length ? (
        <>
          <p className={s.sectionLabel}>Finished</p>
          <ul className={s.list}>{done.map(row)}</ul>
        </>
      ) : null}
      {failed ? (
        <p className={s.small}>
          {failed === 1 ? "1 hat" : `${failed} hats`} couldn't be read just now.{" "}
          <button type="button" className={s.linkButton} onClick={rounds.again}>
            Try again
          </button>
        </p>
      ) : null}
      {serviceDown ? (
        <p className={s.small}>
          {list.length ? "The list of your hats couldn't be fetched, so only the ones this browser has opened are here." : "The list of your hats couldn't be fetched just now."}{" "}
          <button type="button" className={s.linkButton} onClick={rounds.again}>
            Try again
          </button>
        </p>
      ) : rounds.value && !sv.backend && list.length > 0 ? (
        <p className={s.small}>Without the checking service, this list holds the hats this browser has opened.</p>
      ) : null}
    </Screen>
  );
}

/** The hat that needs you most: its dates, who is in, and the one step to take. */
function NextUp({ round, line, label, me, now }: { round: RoundView; line: string; label: string; me: string; now: number }) {
  const step = nextStep(round, me, now);
  const seats = seatsOf(round, me, now, null, 0);
  const links = round.startedAt === 0 ? round.links.filter((l) => l.state === "open").length : 0;
  const inHat = seats.filter((x) => x.state !== "invited").length;
  const total = seats.length + links;
  const dates = hatDates(round, now);
  return (
    <Paper className={s.next}>
      <p className={s.nextEyebrow}>
        {label} · hat {round.id}
      </p>
      <h2 className={s.nextTitle}>{round.title || `Hat ${round.id}`}</h2>
      <p className={s.nextLine}>{line}</p>

      <ol className={s.track} style={{ "--n": dates.length } as CSSProperties}>
        {dates.map((d) => (
          <li key={d.key} className={s[`at-${d.state}`]} aria-current={d.state === "next" ? "step" : undefined}>
            <span className={s.dot} aria-hidden />
            <span className={s.trackLabel}>{DATE_LABELS[d.key]}</span>
            <time dateTime={new Date(d.at * 1000).toISOString()} className={s.trackDate}>
              {dateLine(d.at)}
            </time>
          </li>
        ))}
      </ol>

      <div className={s.people}>
        <ul className={s.slips} aria-hidden>
          {seats.map((x, i) => (
            <li key={x.key} className={x.state === "invited" ? s.slipOut : s.slipIn} style={{ "--c": `var(--paper-${(i % 4) + 1})`, "--r": `${((i * 7) % 9) - 4}deg` } as CSSProperties} title={x.you ? `${x.name} (you)` : x.name} />
          ))}
          {Array.from({ length: links }, (_, i) => (
            <li key={`link${i}`} className={s.slipOut} style={{ "--r": `${((i * 5) % 7) - 3}deg` } as CSSProperties} />
          ))}
        </ul>
        <p className={s.peopleLine}>{round.startedAt === 0 ? `${inHat} of ${total} in the hat` : `${seats.length} people in the draw`}</p>
      </div>

      <div className={s.nextActions}>
        <Button onClick={() => navigate(step.to)}>{step.label}</Button>
        {round.host === me && !step.to.endsWith("/host") ? (
          <Button kind="secondary" onClick={() => navigate(`/r/${round.id}/host`)}>
            Host room
          </Button>
        ) : null}
      </div>
    </Paper>
  );
}

/** The hat's picture: your keepsake once it is made, otherwise a coloured slip with the hat's initial. */
function HatThumb({ round, me }: { round: RoundView; me: string }) {
  const sv = useServices();
  const token = memberOf(round, me)?.keepsake ?? "";
  const pic = useRead(token ? `thumb:${token}` : null, () => keepsakePicture(sv.rpc, sv.cfg.realm, token));
  const initial = [...(round.title.trim() || "?")][0]!.toUpperCase();
  return (
    <span className={s.thumb}>
      {pic.value ? (
        <Ornament svg={pic.value.svg} alt="" size={46} />
      ) : (
        <span className={s.thumbSlip} style={{ "--c": `var(--paper-${(round.id % 4) + 1})`, "--r": `${(round.id % 5) * 2 - 4}deg` } as CSSProperties} aria-hidden>
          {initial}
        </span>
      )}
    </span>
  );
}
