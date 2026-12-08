// Awards 2026: a medal on a ribbon, with op-art rings, the award's emblem, and
// pips around the rim that grow with the owner's record. Integer maths only;
// realms/designs/awards2026 must give the same bytes.
import { type Attribute, type Design, type Input, Rand, div, dot, factOf, hexPrefix, initials, pt, sha256, starPath, strokeText } from "../toolkit.ts";

const ID = "awards-2026";

/** Ribbon, ribbon stripe, medal rings a and b, accent. */
type Pal = readonly [ribbon: string, stripe: string, a: string, b: string, accent: string];

const PALETTES: readonly Pal[] = [
  ["#ff2d55", "#ffffff", "#111111", "#f5f5f5", "#ffd400"],
  ["#2747ff", "#9ff3ff", "#0b1b3a", "#e8f6ff", "#ff4d8d"],
  ["#00c2a8", "#1d1d1d", "#1d1d1d", "#f5f5f5", "#ff1d58"],
  ["#7a00ff", "#00f5d4", "#0b0016", "#f2ecff", "#d4ff00"],
  ["#ff6b00", "#1b1b3a", "#1b1b3a", "#fff3e0", "#00f5ff"],
];

/** What each launch award shows, and which fact counts its pips. */
interface Kind {
  label: string;
  fact: string;
  emblem: (cx: number, cy: number, ink: string) => string;
}

const KINDS: Record<string, Kind> = {
  "first-round": {
    label: "FIRST ROUND",
    fact: "kept",
    emblem: (cx, cy, ink) => dot(cx, cy + 4, 14, ink) + `<rect x="${cx - 5}" y="${cy - 16}" width="10" height="7" rx="2" fill="${ink}"/>` + dot(cx, cy - 20, 3, "none", ` stroke="${ink}" stroke-width="2"`),
  },
  detective: {
    label: "DETECTIVE",
    fact: "detective",
    emblem: (cx, cy, ink) => dot(cx - 4, cy - 4, 12, "none", ` stroke="${ink}" stroke-width="5"`) + `<path d="M${cx + 5} ${cy + 5}L${cx + 16} ${cy + 16}" stroke="${ink}" stroke-width="7" stroke-linecap="round"/>`,
  },
  watchdog: {
    label: "WATCHDOG",
    fact: "watchdog",
    emblem: (cx, cy, ink) => `<path d="M${cx - 20} ${cy}Q${cx} ${cy - 18} ${cx + 20} ${cy}Q${cx} ${cy + 18} ${cx - 20} ${cy}Z" fill="none" stroke="${ink}" stroke-width="4"/>` + dot(cx, cy, 6, ink),
  },
  host: {
    label: "HOST",
    fact: "hosted",
    emblem: (cx, cy, ink) => `<path d="${starPath(cx, cy, 20, 9)}" fill="${ink}"/>`,
  },
  spark: {
    label: "SPARK",
    fact: "spark",
    emblem: (cx, cy, ink) => `<path d="M${cx + 4} ${cy - 22}L${cx - 12} ${cy + 3}L${cx - 1} ${cy + 3}L${cx - 5} ${cy + 22}L${cx + 12} ${cy - 4}L${cx + 1} ${cy - 4}Z" fill="${ink}"/>`,
  },
};

/** An award this design does not know: a burst, its label from the realm, and the kept count. */
function kindOf(input: Input): Kind {
  return (
    KINDS[input.award] ?? {
      label: input.title,
      fact: "kept",
      emblem: (cx: number, cy: number, ink: string) => `<path d="${starPath(cx, cy, 20, 12)}" fill="${ink}"/>` + dot(cx, cy, 6, ink),
    }
  );
}

interface Traits {
  palette: number;
  p: Pal;
  rings: number;
  ini: string;
  id: string;
}

function pick(input: Input): Traits {
  // The award key picks the colours, so every Detective medal matches; the seed varies the rings.
  const palette = new Rand("family", input.roundSeed).int(PALETTES.length);
  const r = new Rand("ornament", input.seed);
  return {
    palette,
    p: PALETTES[palette]!,
    rings: 5 + r.int(4),
    ini: initials(input.name),
    id: "a" + hexPrefix(sha256(input.seed), 4) + (input.bare ? "b" : ""),
  };
}

function render(input: Input): string {
  const t = pick(input);
  const k = kindOf(input);
  const [ribbon, stripe, a, b, accent] = t.p;
  const cx = 120;
  const cy = 170;
  const id = t.id;
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 300" width="240" height="300">`;
  o += `<defs><clipPath id="${id}c"><circle cx="${cx}" cy="${cy}" r="70"/></clipPath>`;
  o += `<radialGradient id="${id}h" cx="34%" cy="30%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>`;
  o += `<linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a5200"/><stop offset=".4" stop-color="#e9c46a"/><stop offset=".55" stop-color="#fffbe6"/><stop offset=".7" stop-color="#e9c46a"/><stop offset="1" stop-color="#8a6412"/></linearGradient></defs>`;
  if (!input.bare) o += `<rect width="240" height="300" rx="18" fill="#101018"/>`;
  // The ribbon, in a V, with a stripe down each side.
  o += `<path d="M70 0L106 0L134 108L98 108Z" fill="${ribbon}"/><path d="M170 0L134 0L106 108L142 108Z" fill="${ribbon}"/>`;
  o += `<path d="M85 0L92 0L120 108L113 108Z" fill="${stripe}"/><path d="M155 0L148 0L120 108L127 108Z" fill="${stripe}"/>`;
  // The medal: a gold rim, then op-art rings that drift with the seed.
  o += dot(cx, cy, 80, `url(#${id}m)`) + dot(cx, cy, 80, "none", ' stroke="#5a3d00" stroke-width="1.5"');
  o += `<g clip-path="url(#${id}c)">` + `<rect x="40" y="90" width="160" height="160" fill="${b}"/>`;
  const r = new Rand("rings", input.seed);
  const dx = r.int(21) - 10;
  const dy = r.int(21) - 10;
  const w = div(70, t.rings);
  for (let i = 0, rad = 70; rad > 30; i++, rad -= w) o += dot(cx + div(dx * (70 - rad), 70), cy + div(dy * (70 - rad), 70), rad, i % 2 === 0 ? a : b);
  o += dot(cx, cy, 30, a) + dot(cx, cy, 30, "none", ` stroke="${accent}" stroke-width="3"`);
  o += k.emblem(cx, cy, accent);
  o += `<rect x="40" y="90" width="160" height="160" fill="url(#${id}h)"/></g>`;
  // One pip on the rim for each time the owner did the thing, up to twenty.
  const pips = Math.min(factOf(input, k.fact), 20);
  for (let j = 0; j < pips; j++) {
    const [x, y] = pt(cx, cy, 75, j);
    o += dot(x, y, 4, accent, ' stroke="#3d2a00" stroke-width="1"');
  }
  // The owner's initials on a tab under the medal.
  if (t.ini !== "") {
    o += `<rect x="${cx - 22}" y="${cy + 84}" width="44" height="20" rx="10" fill="${ribbon}"/>`;
    o += strokeText(t.ini, cx, cy + 88, 2, stripe, "2");
  }
  if (!input.bare) {
    o += `<g transform="translate(120 280) scale(.65)">${strokeText(k.label, 0, 0, 2, "#f5f5f5", "2")}</g>`;
  }
  return o + `</svg>`;
}

function traits(input: Input): Attribute[] {
  const t = pick(input);
  return [
    { key: "Design", value: ID },
    { key: "Award", value: input.award },
    { key: "Palette", value: String(t.palette + 1) },
    { key: "Rings", value: String(t.rings) },
  ];
}

/** The launch awards' medal. */
export const awards2026: Design = { id: ID, kind: "award", themes: [], render, traits };
