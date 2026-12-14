// "Your hats": every round this wallet is in, what each one needs, and the latest ornaments from the tree.
import { keepsakePicture, treeOf } from "@blind-hat/client";
import type { RoundView } from "@blind-hat/chain";
import { useRead, useNow, useServices } from "../app/context.tsx";
import { hasGroup, hatLine } from "../app/hats.ts";
import { Link, navigate } from "../app/route.tsx";
import { memberOf } from "../app/stage.ts";
import { Button } from "../ui/parts/Button.tsx";
import { Ornament } from "../ui/parts/Ornament.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { Slip } from "../ui/parts/Slip.tsx";
import { problemWords } from "../ui/words.ts";
import { Hanging } from "./Hanging.tsx";
import s from "./Home.module.css";
import { NoHats } from "./NoHats.tsx";
import { WalletCorner } from "./WalletCorner.tsx";

/** `/` once this browser knows a wallet. */
export function YourHats({ address }: { address: string }) {
  const sv = useServices();
  const now = useNow(60_000);
  const rounds = useRead(`hats:${address}`, () => sv.reads.walletRoundViews(address));
  const designs = useRead("designs", () => sv.reads.designs());
  const label = (key: string): string => designs.value?.occasions.find((o) => o.key === key)?.label ?? "";

  const list = (rounds.value?.rounds ?? []).map((r) => ({ r, ...hatLine(r, address, now) }));
  // Hats that need you first, then the rest, newest first within each.
  const play = list.filter((x) => x.section === "play").sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || b.r.id - a.r.id);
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

  if (rounds.value && !rounds.error && list.length === 0 && failed === 0) return <NoHats address={address} />;

  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow="Your hats"
      title="Every hat you're in"
      lede={play.length ? "Each one keeps its own secrets." : "Rounds you host or joined with this wallet."}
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
      {play.length ? <ul className={s.list}>{play.map(row)}</ul> : null}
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
      {rounds.value && !sv.backend && list.length > 0 ? <p className={s.small}>Without the checking service, this list holds the hats this browser has opened.</p> : null}
    </Screen>
  );
}

/** The hat's picture: your ornament once it is made, otherwise a folded card. */
function HatThumb({ round, me }: { round: RoundView; me: string }) {
  const sv = useServices();
  const token = memberOf(round, me)?.keepsake ?? "";
  const pic = useRead(token ? `thumb:${token}` : null, () => keepsakePicture(sv.rpc, sv.cfg.realm, token));
  return (
    <span className={s.thumb}>
      {pic.value ? <Ornament svg={pic.value.svg} alt="" size={46} /> : <Slip size={58} />}
    </span>
  );
}
