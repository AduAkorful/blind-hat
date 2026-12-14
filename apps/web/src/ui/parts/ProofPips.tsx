import s from "./ProofPips.module.css";

export interface ProofPipsProps {
  /** Proof rounds finished. */
  done: number;
  /** All the proof's rounds; the mix proof has 80. */
  total?: number;
  label?: string;
}

/** One mark per round of the shuffle's proof: paper-coloured when done, coral for the one in hand. */
export function ProofPips({ done, total = 80, label = "Proving the shuffle" }: ProofPipsProps) {
  const n = Math.max(0, Math.min(total, Math.floor(done)));
  return (
    <div className={s.pips} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={n}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < n ? s.on : i === n ? s.now : undefined} />
      ))}
    </div>
  );
}
