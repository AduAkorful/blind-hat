import { initials } from "@blind-hat/ornament";
import s from "./DealtTable.module.css";

/** Where a person stands: in and checked, just in and being checked, or not in yet. */
export type SeatState = "sealed" | "checking" | "invited";

export interface Seat {
  key: string;
  name: string;
  state: SeatState;
  you?: boolean;
  /** Dealt in since the table was first drawn, so it slides in. */
  fresh?: boolean;
}

const LABEL: Record<SeatState, string> = { sealed: "In", checking: "Checking", invited: "Not in yet" };

/** The waiting room: a place card per person, dealt onto a tray. */
export function DealtTable({ seats, label = "The people in the hat" }: { seats: readonly Seat[]; label?: string }) {
  return (
    <div className={s.tray} role="group" aria-label={label}>
      <ul className={s.cards}>
        {seats.map((p, i) => (
          <li key={p.key} className={s.seat} style={{ "--i": i } as React.CSSProperties}>
            <span className={[s.card, s[p.state], p.you ? s.you : "", p.fresh ? s.fresh : ""].join(" ")} aria-hidden>
              {p.state === "invited" ? "?" : initials(p.name).slice(0, 2) || "?"}
            </span>
            <span className={p.state === "invited" ? `${s.name} ${s.dim}` : s.name}>
              {p.name}
              {p.you ? <span className="visually-hidden"> (you)</span> : null}
            </span>
            <span className={p.state === "sealed" ? s.state : `${s.state} ${s.dim}`}>{p.you ? "You" : LABEL[p.state]}</span>
          </li>
        ))}
      </ul>
      <p className={s.legend}>
        <span>Sealed: in and checked</span>
        <span>Glowing: just went in</span>
        <span>Dashed: not in yet</span>
      </p>
    </div>
  );
}
