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

const LABEL: Record<SeatState, string> = { sealed: "sealed", checking: "being checked", invited: "not in yet" };

/** The waiting room: a slip of paper per person, an outline until theirs is in. */
export function DealtTable({ seats, label = "The people in the hat" }: { seats: readonly Seat[]; label?: string }) {
  return (
    <ul className={s.cards} aria-label={label}>
      {seats.map((p, i) => (
        <li key={p.key} className={[s.card, s[p.state], p.fresh ? s.fresh : ""].join(" ")} style={{ "--i": i } as React.CSSProperties}>
          <span className={p.name.includes("…") ? `${s.name} ${s.wallet}` : s.name}>{p.name}</span>
          <span className={s.state}>{p.you ? `you, ${LABEL[p.state]}` : LABEL[p.state]}</span>
        </li>
      ))}
    </ul>
  );
}
