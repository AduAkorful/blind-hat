import type { ButtonHTMLAttributes, ReactNode } from "react";
import s from "./Button.module.css";

export type ButtonKind = "primary" | "secondary" | "link";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  kind?: ButtonKind;
  /** Content width instead of the full row, for buttons inside panels. */
  small?: boolean;
  /** Shown in place of the label while the step runs; the button is disabled meanwhile. */
  busy?: ReactNode;
}

/** A button. Primary is the coral step forward; one per screen. */
export function Button({ kind = "primary", small, busy, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  const cls = [s.button, s[kind], small ? s.small : "", className ?? ""].join(" ");
  return (
    <button type={type} className={cls} disabled={disabled || !!busy} aria-busy={busy ? true : undefined} {...rest}>
      {busy || children}
    </button>
  );
}
