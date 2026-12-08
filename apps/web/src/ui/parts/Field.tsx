import { type ChangeEvent, type ReactNode, useId } from "react";
import { PublicNote } from "./PublicNote.tsx";
import s from "./Field.module.css";

export interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** A line under the field. */
  hint?: ReactNode;
  /** Marks what is written to the chain, where anyone can read it. */
  isPublic?: string;
  /** A text box of this many rows instead of one line. */
  rows?: number;
  /** The realm counts bytes; the field shows how many are left near the end. */
  maxBytes?: number;
  autoComplete?: string;
  spellCheck?: boolean;
  mono?: boolean;
  /** Wallet addresses: a plain face, where 1 and l look different. */
  address?: boolean;
  placeholder?: string;
  /** Enter in a one-line field does this, as it would submit a form. */
  onEnter?: () => void;
  /** A one-line field of another kind, such as a date and time. */
  type?: "text" | "datetime-local";
  inputMode?: "text" | "decimal";
  disabled?: boolean;
}

const enc = new TextEncoder();

/** A labelled text field. Its hint and public note are read with it. */
export function Field({ label, value, onChange, hint, isPublic, rows, maxBytes, autoComplete = "off", spellCheck, mono, address, placeholder, onEnter, type = "text", inputMode, disabled }: FieldProps) {
  const id = useId();
  const used = maxBytes ? enc.encode(value).length : 0;
  const left = maxBytes ? maxBytes - used : 0;
  const change = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value);
  const common = {
    id,
    value,
    onChange: change,
    autoComplete,
    placeholder,
    disabled,
    "aria-describedby": `${id}-hint`,
    "aria-invalid": maxBytes && left < 0 ? true : undefined,
    className: [s.input, mono ? s.mono : "", address ? s.address : ""].join(" "),
    ...(spellCheck === undefined ? {} : { spellCheck }),
  };
  return (
    <div className={s.field}>
      <label htmlFor={id} className={s.label}>
        {label}
      </label>
      {rows ? (
        <textarea rows={rows} {...common} />
      ) : (
        <input type={type} inputMode={inputMode} {...common} onKeyDown={onEnter ? (e) => e.key === "Enter" && !e.nativeEvent.isComposing && onEnter() : undefined} />
      )}
      <p id={`${id}-hint`} className={s.hint}>
        {hint}
        {isPublic ? <PublicNote>{isPublic}</PublicNote> : null}
        {maxBytes && left < 40 ? <span className={left < 0 ? s.over : s.count}>{left < 0 ? `${-left} too many characters` : `${left} left`}</span> : null}
      </p>
    </div>
  );
}
