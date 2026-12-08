// Draws Blind Hat's NFTs as one SVG string each, from a seed and inputs.
// Integer maths only, so each design's Gno package in realms/ gives the same
// bytes.
import type { Design } from "./toolkit.ts";
import { awards2026 } from "./designs/awards2026.ts";
import { birthday2026 } from "./designs/birthday2026.ts";
import { secretSanta2026 } from "./designs/secretsanta2026.ts";

export {
  type Attribute,
  type Charm,
  type Design,
  type Fact,
  type Input,
  type Theme,
  CHARMS,
  FACT_KEYS,
  Rand,
  charmsInOrder,
  escapeXml,
  factOf,
  glyphOf,
  initials,
  strokeText,
  textPath,
  textWidth,
} from "./toolkit.ts";
export { awards2026 } from "./designs/awards2026.ts";
export { birthday2026 } from "./designs/birthday2026.ts";
export { secretSanta2026 } from "./designs/secretsanta2026.ts";

/** Every design, by id. A published design never changes. */
export const designs: ReadonlyMap<string, Design> = new Map([secretSanta2026, awards2026, birthday2026].map((d) => [d.id, d]));
