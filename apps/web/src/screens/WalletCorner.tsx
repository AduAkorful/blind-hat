import { useState } from "react";
import { useNotices, useSeen, useServices, useWallet } from "../app/context.tsx";
import { current, unseen } from "../app/notices.ts";
import { Link } from "../app/route.tsx";
import { shortAddress } from "../app/stage.ts";
import { Button } from "../ui/parts/Button.tsx";
import { Sheet } from "../ui/parts/Sheet.tsx";
import { toast } from "../ui/parts/Toast.tsx";
import { problemWords } from "../ui/words.ts";
import { NoticeList } from "./NoticeList.tsx";
import s from "./WalletCorner.module.css";

/** The top bar's wallet: connect, or the address in use. */
export function WalletCorner() {
  const sv = useServices();
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const notices = useNotices();
  const waiting = unseen(current(notices.value ?? [], Math.floor(Date.now() / 1000)), useSeen()).length;
  const bell = w.address ? (
    <button type="button" className={s.bell} aria-haspopup="dialog" aria-label={waiting ? `Notices, ${waiting} new` : "Notices"} onClick={() => setOpen(true)}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
        <path d="M10 21h4" />
      </svg>
      {waiting ? <span className={s.count}>{waiting > 9 ? "9+" : waiting}</span> : null}
    </button>
  ) : null;
  const sheet = (
    <Sheet open={open} onClose={() => setOpen(false)} title="Notices">
      {open ? <NoticeList onLeave={() => setOpen(false)} /> : null}
    </Sheet>
  );

  if (w.status === "ready" && w.address)
    return (
      <span className={s.corner}>
        {bell}
        <Link to="/me" className={s.chip} title={`${w.address}: your profile`}>
          <span className={s.dot} aria-hidden />
          <span className="visually-hidden">Connected wallet </span>
          <span className={s.address}>{shortAddress(w.address)}</span>
        </Link>
        {sheet}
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
    <span className={s.corner}>
      {bell}
      <Button kind="secondary" small onClick={() => void connect()} busy={busy || w.status === "connecting" ? "Connecting…" : undefined}>
        {w.status === "known" ? "Reconnect" : "Connect wallet"}
      </Button>
      {sheet}
    </span>
  );
}
