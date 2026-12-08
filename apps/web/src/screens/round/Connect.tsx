import { useState } from "react";
import { useAdena, useServices, useWallet } from "../../app/context.tsx";
import { ArchFrame } from "../../ui/parts/ArchFrame.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { Notice, Small } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Seal } from "../../ui/parts/Seal.tsx";
import { problemWords } from "../../ui/words.ts";
import { eyebrowOf } from "./RoundBits.tsx";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

/**
 * Connecting Adena. Adena adds itself a moment after the page loads, so this
 * looks for it before saying it is missing. The invitation stays in the
 * address, so coming back after installing finds the same round.
 */
export function Connect({ round, onBack }: RoundProps & { onBack?: () => void }) {
  const sv = useServices();
  const w = useWallet();
  const adena = useAdena();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const network = sv.cfg.network === "local" ? "your local chain" : sv.cfg.chainId;

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await sv.connectAdena();
    } catch (e) {
      setError(problemWords(e));
    } finally {
      setBusy(false);
    }
  };
  const back = onBack ? (
    <Button kind="link" onClick={onBack}>
      Back to the invitation
    </Button>
  ) : null;

  if (adena === "missing")
    return (
      <Screen
        eyebrow={eyebrowOf(round)}
        title="Get Adena, then come back"
        lede="Blind Hat uses Adena, a wallet for gno.land, to put your card in the hat. It takes a couple of minutes."
        foot={
          <>
            <Button onClick={() => location.reload()}>I've added Adena</Button>
            {back}
          </>
        }
      >
        <ol className={s.steps}>
          <li>
            Add Adena to this browser from{" "}
            <a href="https://adena.app/" target="_blank" rel="noreferrer">
              adena.app
            </a>
            .
          </li>
          <li>Create a wallet in it, or import yours, and switch it to {network}.</li>
          <li>Come back to this page. Your invitation is kept in its address.</li>
        </ol>
      </Screen>
    );

  return (
    <Screen
      eyebrow={eyebrowOf(round)}
      title={w.status === "known" ? "Reconnect your wallet" : "Connect your wallet"}
      lede="Connecting shares your wallet's address with this page. Nothing is sent until you say so."
      art={
        <ArchFrame closed className={s.card}>
          <Seal size={88} label="A sealed card" />
        </ArchFrame>
      }
      artFirst
      foot={
        <>
          <Button onClick={() => void connect()} disabled={adena !== "here"} busy={busy || w.status === "connecting" ? "Waiting for Adena…" : adena === "looking" ? "Looking for Adena…" : undefined}>
            Connect Adena
          </Button>
          {back}
        </>
      }
    >
      {error ? <Notice title="Not connected">{error}</Notice> : <Small center>Adena asks you to approve the connection.</Small>}
    </Screen>
  );
}
