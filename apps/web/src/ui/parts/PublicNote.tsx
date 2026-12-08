import type { ReactNode } from "react";
import s from "./PublicNote.module.css";

/**
 * Marks something everyone can read, because it is written to the chain:
 * a name, a wish, a share. Private things never carry it.
 */
export function PublicNote({ children = "Public" }: { children?: ReactNode }) {
  return <span className={s.note}>{children}</span>;
}
