import type { CSSProperties, ReactNode } from "react";
import s from "./InHat.module.css";

export interface InHatProps {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * Looking down into the hat: the pile of folded slips, spilling past its own box
 * and fading into the page. What is inside lies on top of the pile; a line
 * of words (a paragraph) gets a dark label so it can be read there.
 */
export function InHat({ children, className, style }: InHatProps) {
  return (
    <div className={[s.hat, className ?? ""].join(" ")} style={style}>
      {children}
    </div>
  );
}
