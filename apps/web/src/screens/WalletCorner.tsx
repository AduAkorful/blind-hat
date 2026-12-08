import { useState } from "react";
import { useServices, useWallet } from "../app/context.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { toast } from "../ui/parts/Toast.tsx";
import { problemWords } from "../ui/words.ts";
import s from "./WalletCorner.module.css";

/** A wallet address shortened for the screen. Code and links always carry it whole. */
export const shortAddress = (a: string): string => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** The top bar's wallet: connect, or the address in use. */
export function WalletCorner() {
  const sv = useServices();
  const w = useWallet();
  const [busy, setBusy] = useState(false);

  if (w.status === "ready" && w.address)
    return (
      <span className={s.chip} title={w.address}>
        <span className={s.dot} aria-hidden />
        <span className="visually-hidden">Connected wallet </span>
        {shortAddress(w.address)}
      </span>
    );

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
    <Button kind="secondary" small onClick={() => void connect()} busy={busy || w.status === "connecting" ? "Connecting…" : undefined}>
      {w.status === "known" ? "Reconnect wallet" : "Connect wallet"}
    </Button>
  );
}
