// Pieces the new-hat form and the host room share.
import type { Input } from "@blind-hat/ornament";
import { designs } from "@blind-hat/ornament";
import { useEffect, useId, useRef, useState } from "react";
import { fromLocalInput, toLocalInput } from "../../app/draft.ts";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Ornament } from "../../ui/parts/Ornament.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { DATE_LABELS, problemWords } from "../../ui/words.ts";
import s from "./host.module.css";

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

export type DateKey = keyof typeof DATE_LABELS;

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
  hint?: string;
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
                <DateField which={r.which} label="Date and time" value={r.value} onChange={(at) => onChange(r.which, at)} hint={r.hint} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
