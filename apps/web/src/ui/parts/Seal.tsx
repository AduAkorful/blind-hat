import s from "./Seal.module.css";

export interface SealProps {
  /** Diameter in pixels. */
  size?: number;
  /** The halves have parted. */
  broken?: boolean;
  /** Makes the seal a button that breaks it; its label says what breaking shows. */
  onBreak?: () => void;
  label?: string;
}

/**
 * The gold "BH" seal. As a button it breaks in two: the halves part and fade,
 * and the screen shows what was sealed. Reduced motion skips straight to broken.
 */
export function Seal({ size = 96, broken, onBreak, label }: SealProps) {
  const halves = (
    <>
      <span className={`${s.half} ${s.left}`}>BH</span>
      <span className={`${s.half} ${s.right}`}>BH</span>
    </>
  );
  const cls = [s.seal, broken ? s.broken : ""].join(" ");
  const style = { "--s": `${size}px` } as React.CSSProperties;
  if (onBreak)
    return (
      <button type="button" className={cls} style={style} onClick={onBreak} aria-label={label ?? "Break the seal"} disabled={broken}>
        {halves}
      </button>
    );
  return (
    <span className={cls} style={style} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {halves}
    </span>
  );
}
