import type { WalletRound } from "@blind-hat/client";
import { useEffect, useState } from "react";
import { useServices, useWallet } from "../app/context.tsx";
import { Link, navigate } from "../app/route.tsx";
import { ArchFrame } from "../ui/parts/ArchFrame.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { DateLine } from "../ui/parts/DateLine.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { Seal } from "../ui/parts/Seal.tsx";
import { DATE_LABELS, problemWords } from "../ui/words.ts";
import s from "./Home.module.css";
import { WalletCorner } from "./WalletCorner.tsx";

/** `/`: a stranger's landing, or "Your hats" once this browser knows a wallet. */
export function Home() {
  const w = useWallet();
  return w.address ? <YourHats address={w.address} /> : <Landing />;
}

function Landing() {
  return (
    <Screen
      layout="split"
      corner={<WalletCorner />}
      eyebrow="Gift draws"
      title={
        <>
          Draw names. <em>Nobody</em> can peek.
        </>
      }
      lede="Everyone shuffles a sealed card into the hat. Each person learns only who they give to. Not even the host can see the rest."
      art={
        <ArchFrame closed className={s.hero}>
          <Seal size={112} label="The Blind Hat seal" />
          <p className={s.heroLine}>Your person stays sealed until you break it.</p>
        </ArchFrame>
      }
      artFirst
      foot={
        <>
          <Button onClick={() => navigate("/practice")}>Try a practice round</Button>
          <Button kind="secondary" onClick={() => navigate("/new")}>
            Start a hat
          </Button>
          <Button kind="link" onClick={() => navigate("/how")}>
            How nobody can peek
          </Button>
          <p className={s.small}>The practice round needs no wallet and nothing is sent.</p>
        </>
      }
    />
  );
}

function YourHats({ address }: { address: string }) {
  const sv = useServices();
  const [rounds, setRounds] = useState<WalletRound[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    sv.reads.walletRounds(address).then(
      (r) => live && setRounds(r),
      (e: unknown) => live && setError(problemWords(e)),
    );
    return () => {
      live = false;
    };
  }, [sv, address]);

  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow="Your hats"
      title="Every hat you're in"
      lede="Rounds you host or joined with this wallet."
      side={
        <>
          <Button onClick={() => navigate("/new")}>Start a hat</Button>
          <Button kind="secondary" onClick={() => navigate("/practice")}>
            Practice round
          </Button>
        </>
      }
    >
      {error ? <p className={s.small}>{error}</p> : null}
      {rounds === null && !error ? <p className={s.small}>Reading your hats…</p> : null}
      {rounds?.length === 0 ? <p className={s.empty}>No hats yet. Start one, or open the invitation link a host sent you.</p> : null}
      {rounds?.length ? (
        <ul className={s.list}>
          {rounds.map((r) => (
            <li key={r.id}>
              <Link to={`/r/${r.id}`} className={s.row}>
                <span className={s.rowTitle}>{r.title}</span>
                <DateLine label={DATE_LABELS.exchangeAt} at={r.exchangeAt} />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </Screen>
  );
}
