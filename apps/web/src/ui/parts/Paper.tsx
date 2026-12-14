import type { CSSProperties, ReactNode } from "react";
import s from "./Paper.module.css";

/** An unfolded slip with words on it. Everything inside is set in dark ink. */
export function Paper({ children, className, style }: { children?: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={[s.paper, className ?? ""].join(" ")} style={style}>
      {children}
    </div>
  );
}
