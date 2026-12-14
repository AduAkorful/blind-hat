import type { CSSProperties, ReactNode } from "react";
import s from "./Slip.module.css";

export interface SlipProps {
  /** Width in pixels. */
  size?: number;
  /** Unfolded. */
  open?: boolean;
  /** Makes the slip a button that unfolds it; its label says what that shows. */
  onOpen?: () => void;
  label?: string;
  /** Written on the outside of the folded slip. */
  outside?: string;
  /** Written inside. Only rendered once open, and read aloud once. */
  children?: ReactNode;
}

/** Below this width a slip is a picture of one, with nothing written on it. */
const WRITTEN = 120;

/**
 * A folded slip of paper. As a button it unfolds: the top half lifts and what
 * is written inside runs across the fold. Reduced motion skips straight to open.
 */
export function Slip({ size = 230, open, onOpen, label, outside = "for your eyes", children }: SlipProps) {
  const inside = open && children ? children : null;
  const paper = (
    <span className={s.sheet} aria-hidden>
      <span className={`${s.half} ${s.bottom}`}>
        <span className={s.inside}>{inside}</span>
      </span>
      <span className={`${s.half} ${s.top}`}>
        <span className={s.front}>
          <span className={s.inside}>{inside}</span>
        </span>
        <span className={s.back}>{size >= WRITTEN ? <span className={s.outside}>{outside}</span> : null}</span>
      </span>
    </span>
  );
  const cls = [s.slip, open ? s.open : "", size < WRITTEN ? s.mini : ""].join(" ");
  const style = { "--s": `${size}px` } as CSSProperties;
  return (
    <span className={cls} style={style}>
      {paper}
      {/* A button laid over the paper, so the paper itself stays put and can unfold. */}
      {onOpen && !open ? <button type="button" className={s.hit} onClick={onOpen} aria-label={label ?? "Unfold the card"} /> : null}
      {inside ? <span className="visually-hidden">{inside}</span> : label && !onOpen ? <span className="visually-hidden">{label}</span> : null}
    </span>
  );
}
