// Builds a keepsake ornament as one SVG string from its seed and inputs.
// Integer maths only, so the Gno port in realms/lib/ornament and
// realms/editions/y2026 gives the same bytes.
import type { Edition } from "./toolkit.ts";
import { y2026 } from "./editions/y2026.ts";

export {
  type Attribute,
  type Charm,
  type Edition,
  type Input,
  CHARMS,
  Rand,
  charmsInOrder,
  escapeXml,
  initials,
} from "./toolkit.ts";
export { y2026 } from "./editions/y2026.ts";

/** Every edition, by year. A published edition never changes. */
export const editions: ReadonlyMap<number, Edition> = new Map([[y2026.year, y2026]]);
