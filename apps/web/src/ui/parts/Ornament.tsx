import { draw } from "@blind-hat/client";
import type { Input } from "@blind-hat/ornament";
import { useMemo } from "react";
import s from "./Ornament.module.css";

export interface OrnamentProps {
  /** Drawn here with the same generator the realm uses. */
  input?: Input;
  /** Or an SVG already drawn. */
  svg?: string;
  /** What the picture shows, for people who cannot see it. */
  alt: string;
  /** Width in pixels; the picture keeps its own shape. */
  size?: number;
  /** On a plinth, as the keepsake page shows it. */
  plinth?: boolean;
  className?: string;
}

/** The SVG as an image source. An <img> runs no script, whatever the SVG holds. */
export const svgSrc = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** A keepsake, award or practice ornament. */
export function Ornament({ input, svg, alt, size, plinth, className }: OrnamentProps) {
  const src = useMemo(() => {
    try {
      const out = svg ?? (input ? draw(input) : null);
      return out ? svgSrc(out) : null;
    } catch {
      return null;
    }
  }, [input, svg]);
  const style = size ? { width: size } : undefined;
  return (
    <figure className={[s.frame, plinth ? s.plinth : "", className ?? ""].join(" ")} style={style}>
      {src ? <img className={s.img} src={src} alt={alt} /> : <span className={s.missing} role="img" aria-label={alt} />}
    </figure>
  );
}
