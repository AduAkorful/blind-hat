// Birthday 2026: balloons with stripes or dots, confetti, and the member's
// initials on the biggest balloon. The first design for a second occasion,
// drawn by its own realm, realms/designs/birthday2026, which must give the
// same bytes.
import { type Attribute, type Design, type Input, type Theme, Rand, curvedBand, div, dot, hexPrefix, initials, sha256, strokeText } from "../toolkit.ts";

const ID = "birthday-2026";

interface Family {
  key: string;
  name: string;
  bg: string;
  ink: string;
  balloons: readonly string[];
}

const FAMILIES: readonly Family[] = [
  { key: "party", name: "Party", bg: "#fff5e6", ink: "#3a1d5c", balloons: ["#ff3b5c", "#ffb800", "#00b3a4", "#5b4bff"] },
  { key: "pastel", name: "Pastel", bg: "#f3f0ff", ink: "#4a3f6b", balloons: ["#ffb3c7", "#a5e3d8", "#ffe29a", "#c3b5ff"] },
  { key: "night", name: "Night", bg: "#141428", ink: "#ffe29a", balloons: ["#ff4d8d", "#00e0c6", "#ffd400", "#9b7bff"] },
];

const THEMES: readonly Theme[] = FAMILIES.map((f) => ({ key: f.key, name: f.name }));
const PATTERNS = ["plain", "stripes", "dots"];
const GOLD_BELOW = 131 + 1311;

interface Traits {
  family: Family;
  gold: boolean;
  count: number;
  colour: number;
  pattern: string;
  ini: string;
  id: string;
}

function familyOf(input: Input): Family {
  for (const f of FAMILIES) if (f.key === input.theme) return f;
  return FAMILIES[new Rand("family", input.roundSeed).int(FAMILIES.length)]!;
}

function pick(input: Input): Traits {
  const family = familyOf(input);
  const r = new Rand("ornament", input.seed);
  const gold = r.u16() < GOLD_BELOW;
  return {
    family,
    gold,
    count: 1 + r.int(3),
    colour: r.int(family.balloons.length),
    pattern: PATTERNS[r.int(PATTERNS.length)]!,
    ini: initials(input.name),
    id: "b" + hexPrefix(sha256(input.seed), 4) + (input.bare ? "b" : ""),
  };
}

function balloon(cx: number, cy: number, rx: number, ry: number, fill: string): string {
  return `<path d="M${cx} ${cy + ry}C${cx - rx} ${cy + ry - div(ry, 4)} ${cx - rx} ${cy - ry} ${cx} ${cy - ry}C${cx + rx} ${cy - ry} ${cx + rx} ${cy + ry - div(ry, 4)} ${cx} ${cy + ry}Z" fill="${fill}"/><path d="M${cx - 5} ${cy + ry + 6}L${cx} ${cy + ry - 1}L${cx + 5} ${cy + ry + 6}Z" fill="${fill}"/>`;
}

function render(input: Input): string {
  const t = pick(input);
  const f = t.family;
  const id = t.id;
  const main = t.gold ? `url(#${id}g)` : f.balloons[t.colour]!;
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 300" width="240" height="300">`;
  o += `<defs><clipPath id="${id}c"><path d="M120 200C66 194 66 60 120 60C174 60 174 194 120 200Z"/></clipPath>`;
  o += `<radialGradient id="${id}h" cx="34%" cy="28%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></radialGradient>`;
  if (t.gold) o += `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a5200"/><stop offset=".45" stop-color="#e9c46a"/><stop offset=".6" stop-color="#fff4cc"/><stop offset="1" stop-color="#8a6412"/></linearGradient>`;
  o += `</defs>`;
  if (!input.bare) {
    o += `<rect width="240" height="300" rx="18" fill="${f.bg}"/>`;
    const cr = new Rand("confetti", input.seed);
    for (let i = 0; i < 24; i++) {
      const x = cr.int(240);
      const y = cr.int(300);
      o += `<rect x="${x}" y="${y}" width="${3 + cr.int(4)}" height="3" fill="${f.balloons[cr.int(f.balloons.length)]!}" transform="rotate(${cr.int(180)} ${x} ${y})"/>`;
    }
  }
  // Strings, then the smaller balloons behind the main one.
  o += `<path d="M120 207C112 226 128 240 120 262" stroke="${f.ink}" stroke-width="1.5" fill="none"/>`;
  if (t.count > 1) o += `<path d="M62 150C70 190 100 230 120 262" stroke="${f.ink}" stroke-width="1.2" fill="none"/>` + balloon(62, 112, 30, 38, f.balloons[(t.colour + 1) % f.balloons.length]!);
  if (t.count > 2) o += `<path d="M180 160C170 200 140 230 120 262" stroke="${f.ink}" stroke-width="1.2" fill="none"/>` + balloon(180, 124, 28, 34, f.balloons[(t.colour + 2) % f.balloons.length]!);
  o += balloon(120, 130, 54, 70, main);
  o += `<g clip-path="url(#${id}c)">`;
  if (t.pattern === "stripes") for (let y = 76; y < 200; y += 28) o += curvedBand(y, 10, 6, "#ffffff", ' opacity=".55"');
  if (t.pattern === "dots") for (let y = 74, row = 0; y < 200; y += 18, row++) for (let x = row % 2 === 0 ? 70 : 79; x < 180; x += 18) o += dot(x, y, 4, "#ffffff", ' opacity=".5"');
  if (t.ini !== "") o += strokeText(t.ini, 120, 112, Array.from(t.ini).length === 1 ? 6 : 5, "#ffffff", "4");
  o += `<rect x="60" y="56" width="120" height="150" fill="url(#${id}h)"/></g>`;
  o += `<path d="M112 262L120 256L128 262L120 268Z" fill="${f.balloons[t.colour]!}"/>`;
  if (!input.bare) o += `<g transform="translate(120 280) scale(.65)">${strokeText("HAPPY BIRTHDAY", 0, 0, 2, f.ink, "2")}</g>`;
  return o + `</svg>`;
}

function traits(input: Input): Attribute[] {
  const t = pick(input);
  return [
    { key: "Design", value: ID },
    { key: "Finish", value: t.gold ? "gold" : "matte" },
    { key: "Theme", value: t.family.name },
    { key: "Balloons", value: String(t.count) },
    { key: "Pattern", value: t.pattern },
  ];
}

/** Birthday 2026. */
export const birthday2026: Design = { id: ID, kind: "keepsake", themes: THEMES, render, traits };
