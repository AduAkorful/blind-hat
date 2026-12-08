import type { CSSProperties } from "react";
import { Details } from "./Panel.tsx";
import { Seal } from "./Seal.tsx";
import s from "./Circle.module.css";

/** One card of the circle, in card order. name is null until its owner reveals it. */
export interface CircleSlot {
  key: string;
  name: string | null;
  you?: boolean;
}

/** Past this many people the ring shows marks without names; the list has them all. */
const NAMED = 14;

/**
 * Reveal night's circle: each card gives to the next one round the ring. Names
 * appear as their owners reveal, so the ring fills in during the evening.
 * `first` is the card drawn at the top, such as the reader's own.
 */
export function Circle({ slots, first = 0, label }: { slots: CircleSlot[]; first?: number; label: string }) {
  const n = slots.length;
  const named = n <= NAMED;
  return (
    <div className={s.ring} role="img" aria-label={label}>
      <span className={s.line} aria-hidden="true" />
      <span className={s.centre} aria-hidden="true">
        <Seal size={named ? 64 : 56} />
      </span>
      {slots.map((slot, i) => {
        const at = ((i - first + n) % n) / n;
        const style = { "--a": `${at * 360}deg` } as CSSProperties;
        const cls = [s.slot, named ? s.named : s.mark, slot.name === null ? s.hidden : "", slot.you ? s.you : ""].join(" ");
        return (
          <span key={slot.name === null ? `${slot.key}:hidden` : slot.key} className={cls} style={style} aria-hidden="true">
            {named && slot.name !== null ? <span className={s.name}>{slot.name}</span> : null}
          </span>
        );
      })}
    </div>
  );
}

/** The same circle as lines to read: who gave to whom, as far as the reveals show it. */
export function CircleList({ slots }: { slots: CircleSlot[] }) {
  const n = slots.length;
  const rows: [string, string][] = [];
  slots.forEach((slot, k) => {
    if (slot.name === null) return;
    const next = slots[(k + 1) % n]?.name ?? null;
    rows.push([slot.you ? `${slot.name} (you)` : slot.name, next === null ? "gave to someone not revealed yet" : `gave to ${next}`]);
  });
  const hidden = slots.filter((x) => x.name === null).length;
  return (
    <div className={s.list}>
      {rows.length ? <Details rows={rows} /> : null}
      {hidden ? <p className={s.note}>{hidden === 1 ? "1 card is not revealed yet." : `${hidden} cards are not revealed yet.`}</p> : null}
    </div>
  );
}
