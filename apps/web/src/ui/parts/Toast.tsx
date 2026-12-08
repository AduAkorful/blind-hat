import { Store } from "@blind-hat/client";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import s from "./Toast.module.css";

interface ToastState {
  text: string;
  /** Changes on every toast, so the same words shown twice still restart the timer. */
  n: number;
}

const store = new Store<ToastState | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

/** Shows one short line at the foot of the screen for a few seconds. A new one replaces it. */
export function toast(text: string, ms = 3600): void {
  const n = (store.get()?.n ?? 0) + 1;
  store.set({ text, n });
  clearTimeout(timer);
  timer = setTimeout(() => store.set(null), ms);
}

/**
 * The place toasts appear. Mounted once, at the app's root. It is a popover, so
 * it sits in the top layer and shows above an open sheet too.
 */
export function Toasts() {
  const t = useSyncExternalStore(
    (l) => store.subscribe(l),
    () => store.get(),
  );
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el?.showPopover) return;
    // Showing again moves it above anything opened since, such as a sheet.
    if (el.matches(":popover-open")) el.hidePopover();
    if (t) el.showPopover();
  }, [t]);
  // A hidden popover is not rendered, so screen readers hear the words from a
  // live region that is always there; the popover is only what eyes see.
  return (
    <>
      <div className="visually-hidden" role="status" aria-live="polite">
        {t?.text ?? ""}
      </div>
      <div ref={ref} popover="manual" className={s.region} aria-hidden>
        {t ? (
          <p key={t.n} className={s.toast}>
            {t.text}
          </p>
        ) : null}
      </div>
    </>
  );
}
