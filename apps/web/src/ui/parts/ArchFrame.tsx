import type { CSSProperties, ReactNode } from "react";
import s from "./ArchFrame.module.css";

export interface ArchFrameProps {
  children?: ReactNode;
  /** Close the bottom as well, for a frame that stands alone. */
  closed?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Maison's arch: a gold semicircle top with a second line inside it. */
export function ArchFrame({ children, closed, className, style }: ArchFrameProps) {
  return (
    <div className={[s.arch, closed ? s.closed : "", className ?? ""].join(" ")} style={style}>
      {children}
    </div>
  );
}
