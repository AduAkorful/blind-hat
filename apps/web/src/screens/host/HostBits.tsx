// Pieces the new-hat form and the host room share.
import type { Input } from "@blind-hat/ornament";
import { designs } from "@blind-hat/ornament";
import { useEffect, useId, useRef, useState } from "react";
import type { DesignsView } from "@blind-hat/chain";
import { useRead, useServices, useWallet } from "../../app/context.tsx";
import { DATE_STEPS, type DateKey, type Draft, type Dates, daysOf, fromLocalInput, moveDate, toLocalInput } from "../../app/draft.ts";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Ornament } from "../../ui/parts/Ornament.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { DATE_LABELS, problemWords } from "../../ui/words.ts";
import s from "./host.module.css";

/** The draft's design, or its occasion's default. */
export const designOf = (d: Draft, list: DesignsView): string => d.design || list.occasions.find((o) => o.key === d.occasion)?.default || "";

/** The host's name as guests will read it on the invitation. */
export function useHostName(): string {
  const sv = useServices();
  const w = useWallet();
  const p = useRead(w.address ? `wallet:${w.address}` : null, () => sv.reads.wallet(w.address!));
  return p.value?.nickname || "The host";
}

/** Copies text, and says so. False when the browser refused. */
export async function copyText(text: string, done = "Copied."): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
    return true;
  } catch {
    toast("This browser didn't allow copying. Select the text and copy it by hand.");
    return false;
  }
}

/** One action at a time, with its busy label and its problem in the app's voice. */
export function useAct() {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async <T,>(label: string, step: () => Promise<T>, done?: string): Promise<T | null> => {
    if (busy) return null;
    setBusy(label);
    setProblem(null);
    try {
      const out = await step();
      if (done) toast(done);
      return out;
    } catch (e) {
      setProblem(problemWords(e));
      return null;
    } finally {
      setBusy(null);
    }
  };
  return { busy, problem, run, clear: () => setProblem(null) };
}

/** Bytes that stay the same for a label, so each theme always previews with the same ornament. */
function seedOf(label: string): Uint8Array {
  const out = new Uint8Array(32);
  let h = 2166136261;
  for (let i = 0; i < 32; i++) {
    for (const c of `${label}/${i}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    out[i] = h >>> 24;
  }
  return out;
}

export function previewInput(design: string, occasion: string, theme: string): Input {
  return {
    seed: seedOf(`preview/${design}/${theme}`),
    roundSeed: seedOf(`preview-round/${design}/${theme}`),
    name: "",
    occasion,
    design,
    theme,
    award: "",
    title: "",
    charms: [],
    facts: [],
    bare: false,
  };
}

/** The design's looks as small ornaments, "Surprise us" first. Drawn here by the same generator as the keepsakes. */
export function ThemePicker({ design, occasion, value, onChange }: { design: string; occasion: string; value: string; onChange: (theme: string) => void }) {
  const themes = designs.get(design)?.themes ?? [];
  return (
    <fieldset className={s.group}>
      <legend className={s.legend}>The look of the keepsakes</legend>
      <div className={s.themes} role="radiogroup" aria-label="The look of the keepsakes">
        <button type="button" role="radio" aria-checked={value === ""} className={s.theme} onClick={() => onChange("")}>
          <span className={s.surprise} aria-hidden>
            ?
          </span>
          Surprise us
        </button>
        {themes.map((t) => (
          <button key={t.key} type="button" role="radio" aria-checked={value === t.key} className={s.theme} onClick={() => onChange(t.key)}>
            <Ornament input={previewInput(design, occasion, t.key)} alt="" size={56} />
            {t.name}
          </button>
        ))}
      </div>
      <p className={s.small}>Each person's keepsake is still their own: the look picks the colours the round shares. "Surprise us" lets the draw pick.</p>
    </fieldset>
  );
}

/** A count with − and +. */
export function Stepper({ label, value, onChange, min = 0, max = 100, hint }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; hint?: string }) {
  return (
    <fieldset className={s.group}>
      <legend className={s.legend}>{label}</legend>
      <div className={s.stepper}>
        <button type="button" className={s.stepButton} aria-label={`One fewer: ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <output className={s.count} aria-live="polite">
          {value}
        </output>
        <button type="button" className={s.stepButton} aria-label={`One more: ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </button>
        {hint ? <span className={s.small}>{hint}</span> : null}
      </div>
    </fieldset>
  );
}

/** A date and time field over Unix seconds. An unreadable entry leaves the value as it was. */
export function DateField({ which, label = DATE_LABELS[which], value, onChange, hint }: { which: DateKey; label?: string; value: number; onChange: (at: number) => void; hint?: string }) {
  return (
    <Field
      type="datetime-local"
      label={label}
      value={toLocalInput(value)}
      onChange={(v) => {
        const at = fromLocalInput(v);
        if (at !== null) onChange(at);
      }}
      hint={hint}
    />
  );
}

export interface DateRow {
  which: DateKey;
  value: number;
  /** A date that has passed can be read but not changed. */
  passed?: boolean;
}

/** A round's dates as one list to read. Pressing a date opens it to change, one at a time. */
export function DateList({ rows, onChange }: { rows: DateRow[]; onChange: (which: DateKey, at: number) => void }) {
  const [open, setOpen] = useState<DateKey | null>(null);
  const id = useId();
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) editor.current?.querySelector("input")?.focus();
  }, [open]);
  return (
    <ul className={s.dates}>
      {rows.map((r) => {
        const label = DATE_LABELS[r.which];
        const date = <span className={s.dateValue}>{dateLine(r.value, { time: true })}</span>;
        if (r.passed)
          return (
            <li key={r.which} className={`${s.dateRow} ${s.datePassed}`}>
              <span>{label} (passed)</span>
              {date}
            </li>
          );
        const shown = open === r.which;
        return (
          <li key={r.which}>
            <button type="button" className={s.dateRow} aria-expanded={shown} aria-controls={shown ? `${id}-${r.which}` : undefined} onClick={() => setOpen(shown ? null : r.which)}>
              <span>{label}</span>
              {date}
            </button>
            {shown ? (
              <div ref={editor} id={`${id}-${r.which}`} className={s.dateEdit} role="group" aria-label={label}>
                <DateField which={r.which} label="Date and time" value={r.value} onChange={(at) => onChange(r.which, at)} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const daysText = (days: number, first: boolean): string => {
  if (days === 0) return "The same day";
  const span = days === 30 ? "30 days" : days % 7 === 0 ? (days === 7 ? "1 week" : `${days / 7} weeks`) : days === 1 ? "1 day" : `${days} days`;
  if (first) return days === 1 ? "Tomorrow" : `In ${span}`;
  return `${span} later`;
};

/** A new round's dates: each a number of days after the one before, or a day picked by hand. Moving one moves the rest to fit. */
export function DatePlan({ dates, reveal, now, drawLead, onChange }: { dates: Dates; reveal: boolean; now: number; drawLead: number; onChange: (d: Dates) => void }) {
  const id = useId();
  const [picking, setPicking] = useState<DateKey | null>(null);
  // Typing a date passes through wrong ones ("2" before "2026"), so every keystroke moves the dates as they were at first.
  const before = useRef(dates);
  return (
    <ul className={s.dates}>
      {DATE_STEPS.filter((x) => reveal || x.key !== "revealAt").map(({ key, days }, i) => {
        const match = picking === key ? null : daysOf(dates, key, now, { drawLead });
        return (
          <li key={key} className={s.planRow}>
            <label htmlFor={`${id}-${key}`} className={s.planLabel}>
              {DATE_LABELS[key]}
              <span className={s.planDate}>{dateLine(dates[key], { time: true })}</span>
            </label>
            <select
              id={`${id}-${key}`}
              className={s.select}
              value={match ?? "pick"}
              onChange={(e) => {
                if (e.target.value === "pick") return setPicking(key);
                setPicking(null);
                onChange(moveDate(dates, key, { days: Number(e.target.value) }, now, { drawLead }));
              }}
            >
              {days.map((n) => (
                <option key={n} value={n}>
                  {daysText(n, i === 0)}
                </option>
              ))}
              <option value="pick">Pick a date…</option>
            </select>
            {match === null ? (
              <div className={s.planPick} 
                onFocus={() => {
                  before.current = dates;
                  setPicking(key);
                }}
              >
                <input
                  type="datetime-local"
                  className={s.select}
                  aria-label={`${DATE_LABELS[key]}: date and time`}
                  value={toLocalInput(dates[key])}
                  onChange={(e) => {
                    const at = fromLocalInput(e.target.value);
                    if (at !== null) onChange(moveDate(before.current, key, { at }, now, { drawLead }));
                  }}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
