import type { ReactNode } from "react";
import s from "./Panel.module.css";

/** A quiet box for a group of details, with an optional label and a line at its right. */
export function Panel({ label, aside, children }: { label?: ReactNode; aside?: ReactNode; children?: ReactNode }) {
  return (
    <section className={s.panel}>
      {label || aside ? (
        <div className={s.head}>
          {label ? <h2 className={s.label}>{label}</h2> : <span />}
          {aside ? <span className={s.aside}>{aside}</span> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Label and value pairs, such as a round's dates. */
export function Details({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className={s.details}>
      {rows.map(([k, v], i) => (
        <div key={i} className={s.row}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** News above a screen: what changed in the round, said once, plainly. */
export function Notice({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className={s.notice} role="status">
      <p className={s.noticeTitle}>{title}</p>
      {children ? <p className={s.noticeText}>{children}</p> : null}
    </div>
  );
}

/** One dot per member: coral once they have opened. */
export function Dots({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <div className={s.dots} role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < done ? s.on : undefined} />
      ))}
    </div>
  );
}

/** A small line of help or reassurance. */
export function Small({ children, center }: { children: ReactNode; center?: boolean }) {
  return <p className={center ? `${s.small} ${s.center}` : s.small}>{children}</p>;
}
