import s from "./DateLine.module.css";

export interface DateLineOptions {
  /** Add the time of day. */
  time?: boolean;
  locale?: string;
  /** Defaults to the reader's own. */
  timeZone?: string;
}

/** "Fri 18 Dec" or "Fri 18 Dec, 19:00", in the reader's time zone, from Unix seconds. */
export function dateLine(at: number, { time, locale, timeZone }: DateLineOptions = {}): string {
  const d = new Date(at * 1000);
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone }).format(d);
  if (!time) return day;
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone }).format(d);
  return `${day}, ${clock}`;
}

/** A labelled date, such as "Names in by · Fri 18 Dec". The machine-readable time sits in a <time>. */
export function DateLine({ label, at, time }: { label?: string; at: number; time?: boolean }) {
  const iso = new Date(at * 1000).toISOString();
  return (
    <span className={s.line}>
      {label ? <span className={s.label}>{label}</span> : null}
      <time dateTime={iso} className={s.date}>
        {dateLine(at, { time })}
      </time>
    </span>
  );
}
