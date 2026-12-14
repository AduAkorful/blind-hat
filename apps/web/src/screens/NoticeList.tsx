// What needs you, newest first, and the switch for browser notifications. The
// bell opens it over any page; `/notices` shows the same list on its own.
import { useEffect, useRef, useState } from "react";
import { useBrowserNotify, useNotices, useNow, useRead, useSeen, useServices, useWallet } from "../app/context.tsx";
import { current, noticePath, noticeWords, whenWords } from "../app/notices.ts";
import { navigate } from "../app/route.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Notice as Note, Small } from "../ui/parts/Panel.tsx";
import { toast } from "../ui/parts/Toast.tsx";
import { problemWords } from "../ui/words.ts";
import s from "./NoticeList.module.css";

/** onLeave runs before a notice takes the person to its round. */
export function NoticeList({ onLeave }: { onLeave?: () => void }) {
  const sv = useServices();
  const address = useWallet().address;
  const list = useNotices();
  const seen = useSeen();
  const now = useNow(60_000);
  const rounds = useRead(address ? `notice-rounds:${address}` : null, () => sv.reads.walletRounds(address!));
  // Notices stay marked as new while the list is open, and are seen once it closes.
  const shown = useRef<string[]>([]);
  shown.current = (list.value ?? []).map((n) => n.id);
  useEffect(
    () => () => {
      void sv.markSeen(shown.current);
    },
    [sv],
  );

  // What was new when the list opened stays marked while it is open.
  const [fresh] = useState(() => new Set((list.value ?? []).map((n) => n.id).filter((id) => !seen.has(id))));

  const ns = current(list.value ?? [], now);
  return (
    <div className={s.wrap}>
      {list.error ? (
        <Note title="Couldn't read your notices">
          {problemWords(list.error)}{" "}
          <button type="button" className={s.link} onClick={() => void sv.loadNotices()}>
            Try again
          </button>
        </Note>
      ) : null}
      {list.loading && !list.value ? <Small>Reading your notices…</Small> : null}
      {list.value && ns.length === 0 ? <p className={s.empty}>Nothing needs you right now.</p> : null}
      {ns.length ? (
        <ul className={s.list}>
          {ns.map((n) => {
            const info = rounds.value?.find((r) => r.id === n.round) ?? null;
            const w = noticeWords(n, info);
            const isNew = !seen.has(n.id) || fresh.has(n.id);
            return (
              <li key={n.id} className={s.item}>
                <span className={`${s.dot} ${isNew ? s.on : ""}`} aria-hidden />
                <span className={s.body}>
                  <span className={s.meta}>
                    {info?.title || `Hat ${n.round}`} · {whenWords(n.time, now)}
                    {isNew ? <span className="visually-hidden"> (new)</span> : null}
                  </span>
                  <span className={isNew ? s.textNew : s.text}>{w.text}</span>
                </span>
                {w.action ? (
                  <Button kind="secondary" small onClick={() => {
                      onLeave?.();
                      navigate(noticePath(n));
                    }}>
                    {w.action}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <BrowserSwitch />
    </div>
  );
}

function BrowserSwitch() {
  const sv = useServices();
  const on = useBrowserNotify();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = async (want: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      const out = await sv.setBrowserNotify(want);
      if (out === "denied") setProblem("Your browser said no. Allow notifications for this site in its settings, then try again.");
      if (out === "unsupported") setProblem("This browser can't show notifications.");
      if (out === "on") toast("Browser notifications are on.");
    } catch (e) {
      setProblem(problemWords(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={s.browser}>
      <label className={s.switch}>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)} />
        <span>Show a browser notification when something needs me</span>
      </label>
      {problem ? <Note title="Not turned on">{problem}</Note> : null}
      <Small>Works while Blind Hat is open in a tab, even in the background. Your browser asks once. Reminders with the page closed need more setup and aren't here yet.</Small>
    </section>
  );
}
