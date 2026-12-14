/**
 * Blind Hat's mark: two cards standing in an upturned hat. public/favicon.svg is
 * the same drawing on a tile. It is decoration here: the name always stands beside it.
 */
export function Mark({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="4 2 56 61" width={size} height={(size * 61) / 56} className={className} aria-hidden focusable="false">
      <path fill="var(--accent)" d="M16.5 37q15.5 5.5 31 0L44.5 57q-12.5 5-25 0Z" />
      <ellipse fill="var(--accent)" cx="32" cy="34" rx="26" ry="6.5" />
      <ellipse fill="var(--ground)" cx="32" cy="33.2" rx="16" ry="3.4" />
      <path fill="var(--paper-2)" transform="rotate(15 36 32)" d="M29 33V16a8 8 0 0 1 16 0v17Z" />
      <path fill="var(--paper)" transform="rotate(-11 27 32)" d="M18 33V13a9 9 0 0 1 18 0v20Z" />
      <path fill="var(--accent)" d="M16 33.2a16 3.4 0 0 0 32 0v1.6c-2 5-30 5-32 0Z" />
    </svg>
  );
}
