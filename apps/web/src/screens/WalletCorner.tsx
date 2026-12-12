import { useState } from "react";
import { useServices, useWallet } from "../app/context.tsx";
import { Link } from "../app/route.tsx";
import { shortAddress } from "../app/stage.ts";
import { Button } from "../ui/parts/Button.tsx";
import { toast } from "../ui/parts/Toast.tsx";
import { problemWords } from "../ui/words.ts";
import s from "./WalletCorner.module.css";


/** The top bar's wallet: connect, or the address in use. */
export function WalletCorner() {
  const sv = useServices();
  const w = useWallet();
  const [busy, setBusy] = useState(false);

  if (w.status === "ready" && w.address)
    return (
      <Link to="/me" className={s.chip} title={`${w.address}: your profile`}>
        <span className={s.dot} aria-hidden />
        <span className="visually-hidden">Connected wallet </span>
        {shortAddress(w.address)}
      </Link>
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
