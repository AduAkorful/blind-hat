// The 2026 edition: palettes, hand-drawn parts and how they are put together.
// The parts are first drafts; the art pass replaces them before the frontend.
// realms/editions/y2026 must give the same bytes.
import {
  type Attribute,
  type Edition,
  type Input,
  C12,
  C20,
  Rand,
  S12,
  S20,
  charmsInOrder,
  div,
  escapeXml,
  hexPrefix,
  initials,
  sha256,
} from "../toolkit.ts";

interface Palette {
  base: string;
  band: string;
  accent: string;
  light: string;
}

interface Family {
  name: string;
  bg: string;
  snow: string;
  palettes: Palette[];
}

const pal = (base: string, band: string, accent: string, light: string): Palette => ({ base, band, accent, light });

// Curated palettes in families. A round keeps one family, so its wreath matches.
const FAMILIES: Family[] = [
  {
    name: "Classic",
    bg: "#13231c",
    snow: "#e9f1ea",
    palettes: [pal("#b3261e", "#f3e7d3", "#1e6b4e", "#e8c468"), pal("#1e6b4e", "#f3e7d3", "#b3261e", "#e8c468"), pal("#f3e7d3", "#b3261e", "#1e6b4e", "#e8c468"), pal("#7a1712", "#e8c468", "#f3e7d3", "#1e6b4e")],
  },
  {
    name: "Nordic",
    bg: "#0d1a2b",
    snow: "#dfe9f3",
    palettes: [pal("#1f3a5f", "#e8eef4", "#c8553d", "#9cc3e4"), pal("#e8eef4", "#1f3a5f", "#c8553d", "#9cc3e4"), pal("#9cc3e4", "#ffffff", "#1f3a5f", "#f5d6ba"), pal("#c8553d", "#e8eef4", "#1f3a5f", "#f5d6ba")],
  },
  {
    name: "Candy",
    bg: "#24132b",
    snow: "#ffe3ef",
    palettes: [pal("#e85d9b", "#fff1f6", "#2f9e90", "#ffd166"), pal("#2f9e90", "#fff1f6", "#e85d9b", "#ffd166"), pal("#ffd166", "#e85d9b", "#2f9e90", "#fff1f6"), pal("#fff1f6", "#2f9e90", "#e85d9b", "#ffd166")],
  },
  {
    name: "Midnight",
    bg: "#0b0a22",
    snow: "#d9d2ff",
    palettes: [pal("#2b2d6e", "#c9b6ff", "#f2c14e", "#f7f3e3"), pal("#5b2a86", "#f7f3e3", "#f2c14e", "#c9b6ff"), pal("#0f4c5c", "#f7f3e3", "#fb8b24", "#f2c14e"), pal("#f7f3e3", "#2b2d6e", "#fb8b24", "#c9b6ff")],
  },
  {
    name: "Forest",
    bg: "#141d0e",
    snow: "#eef0e0",
    palettes: [pal("#2d5016", "#f0ead2", "#a3333d", "#dda15e"), pal("#6b4226", "#f0ead2", "#2d5016", "#dda15e"), pal("#a3333d", "#dda15e", "#f0ead2", "#2d5016"), pal("#f0ead2", "#2d5016", "#a3333d", "#dda15e")],
  },
];
const GOLD = pal("#b8860b", "#f6e3a1", "#7a5200", "#fff4cc");

// Bauble bodies, drawn in a 200 x 260 box, centre (100, 150), top near y 82.
const SHAPE_NAMES = ["round", "onion", "teardrop", "finial", "disc"];
const SHAPES: Record<string, string> = {
  round: '<circle cx="100" cy="154" r="72"/>',
  onion: '<path d="M100 78C116 98 172 110 172 158C172 204 136 228 100 228C64 228 28 204 28 158C28 110 84 98 100 78Z"/>',
  teardrop: '<path d="M100 82C144 82 170 114 170 150C170 190 130 214 100 244C70 214 30 190 30 150C30 114 56 82 100 82Z"/>',
  finial: '<path d="M100 82C134 82 154 108 152 140C150 176 124 196 114 220L100 252L86 220C76 196 50 176 48 140C46 108 66 82 100 82Z"/>',
  disc: '<ellipse cx="100" cy="152" rx="76" ry="60"/>',
};
// Where bands may sit on each shape: top and bottom y of the body.
const SPAN: Record<string, [number, number]> = { round: [86, 222], onion: [100, 224], teardrop: [86, 236], finial: [86, 230], disc: [96, 208] };
const GROUNDS = ["plain", "meridians", "diagonal", "dots", "checks"];
const BAND_KINDS = ["star", "snow", "heart", "diamond", "tree", "candy", "dot", "zigzag", "scallop"];
const CAPS = ["ridged", "crown", "dome", "bow"];
const OCCASIONS = new Map([["secret-santa", "SECRET SANTA"]]);
const YEAR = 2026;

// About 1 in 500 glass and 1 in 50 gold, out of 65,536.
const GLASS_BELOW = 131;
const GOLD_BELOW = 131 + 1311;

interface Band {
  kind: string;
  edging: boolean;
  h: number;
}

interface Traits {
  family: Family;
  palette: number;
  p: Palette;
  finish: "matte" | "gold" | "glass";
  shape: string;
  ground: string;
  bands: Band[];
  medallion: boolean;
  monogram: string;
  cap: string;
  id: string;
}

function pick(input: Input): Traits {
  const family = FAMILIES[new Rand("family", input.roundSeed).int(FAMILIES.length)]!;
  const r = new Rand("ornament", input.seed);
  const roll = r.u16();
  const finish = roll < GLASS_BELOW ? "glass" : roll < GOLD_BELOW ? "gold" : "matte";
  const shape = SHAPE_NAMES[r.int(SHAPE_NAMES.length)]!;
  const palette = r.int(family.palettes.length);
  const ground = GROUNDS[r.int(GROUNDS.length)]!;
  const bandCount = 1 + r.int(3);
  const bands: Band[] = [];
  for (let i = 0; i < bandCount; i++) bands.push({ kind: BAND_KINDS[r.int(BAND_KINDS.length)]!, edging: r.int(2) === 1, h: 20 + 4 * r.int(4) });
  // The outer bands mirror each other.
  if (bandCount === 3) bands[2]!.kind = bands[0]!.kind;
  const monogram = initials(input.name);
  const medallion = r.int(3) !== 0 || monogram !== "";
  const cap = CAPS[r.int(CAPS.length)]!;
  return {
    family,
    palette,
    p: finish === "gold" ? GOLD : family.palettes[palette]!,
    finish,
    shape,
    ground,
    bands,
    medallion,
    monogram,
    cap,
    id: "o" + hexPrefix(sha256(input.seed), 4),
  };
}

function motif(kind: string, x: number, y: number, s: number, fill: string, stroke: string): string {
  switch (kind) {
    case "dot":
      return `<circle cx="${x}" cy="${y}" r="${div(s, 3)}" fill="${fill}"/>`;
    case "star": {
      let d = "";
      for (let k = 0; k < 10; k++) {
        const r = k % 2 === 0 ? s : div(s * 42, 100);
        const j = k * 2;
        d += (k === 0 ? "M" : "L") + (x + div(C20[j]! * r, 1000)) + " " + (y + div(S20[j]! * r, 1000));
      }
      return `<path d="${d}Z" fill="${fill}"/>`;
    }
    case "snow": {
      let d = "";
      for (let k = 0; k < 12; k += 2) {
        const ex = x + div(C12[k]! * s, 1000);
        const ey = y + div(S12[k]! * s, 1000);
        const mx = x + div(C12[k]! * s * 6, 10000);
        const my = y + div(S12[k]! * s * 6, 10000);
        const a = (k + 1) % 12;
        const b = (k + 11) % 12;
        const t = div(s, 3);
        d += `M${x} ${y}L${ex} ${ey}M${mx} ${my}L${mx + div(C12[a]! * t, 1000)} ${my + div(S12[a]! * t, 1000)}M${mx} ${my}L${mx + div(C12[b]! * t, 1000)} ${my + div(S12[b]! * t, 1000)}`;
      }
      return `<path d="${d}" stroke="${stroke}" stroke-width="2" stroke-linecap="round" fill="none"/>`;
    }
    case "heart": {
      const h = div(s, 2);
      return `<path d="M${x} ${y + s}C${x - s - h} ${y} ${x - h} ${y - s} ${x} ${y - h}C${x + h} ${y - s} ${x + s + h} ${y} ${x} ${y + s}Z" fill="${fill}"/>`;
    }
    case "diamond":
      return `<path d="M${x} ${y - s}L${x + div(s * 7, 10)} ${y}L${x} ${y + s}L${x - div(s * 7, 10)} ${y}Z" fill="${fill}"/>`;
    case "tree":
      return `<path d="M${x} ${y - s}L${x + div(s * 8, 10)} ${y + div(s * 7, 10)}L${x - div(s * 8, 10)} ${y + div(s * 7, 10)}Z" fill="${fill}"/><rect x="${x - 2}" y="${y + div(s * 7, 10)}" width="4" height="${div(s, 3)}" fill="${stroke}"/>`;
    case "candy":
      return `<path d="M${x - 3} ${y + s}L${x - 3} ${y - div(s, 3)}C${x - 3} ${y - s - 4} ${x + s} ${y - s - 4} ${x + s} ${y - div(s, 3)}" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
  }
  return "";
}

// A band across the body: a strip, optional edging, then a row of motifs, a zigzag or scallops.
function band(r: Rand, y: number, h: number, p: Palette, kind: string, edging: boolean): string {
  let o = `<rect x="0" y="${y}" width="200" height="${h}" fill="${p.band}"/>`;
  if (edging) o += `<rect x="0" y="${y + 2}" width="200" height="2" fill="${p.accent}"/><rect x="0" y="${y + h - 4}" width="200" height="2" fill="${p.accent}"/>`;
  const mid = y + div(h, 2);
  if (kind === "zigzag") {
    let d = "";
    const step = 10 + 2 * r.int(4);
    const amp = div(h, 2) - 5;
    for (let x = 0, k = 0; x <= 200; x += step, k++) d += (k === 0 ? "M" : "L") + x + " " + (k % 2 === 0 ? mid - amp : mid + amp);
    return o + `<path d="${d}" stroke="${p.accent}" stroke-width="3" fill="none" stroke-linejoin="round"/>`;
  }
  if (kind === "scallop") {
    let d = "";
    const w = 12 + 2 * r.int(3);
    for (let x = 0; x < 200; x += w) d += `M${x} ${y + 4}A${div(w, 2)} ${div(w, 2)} 0 0 0 ${x + w} ${y + 4}`;
    return o + `<path d="${d}" stroke="${p.accent}" stroke-width="2.5" fill="none"/>`;
  }
  const gap = 22 + 4 * r.int(4);
  const size = div(h * 36, 100);
  const count = div(200, gap) + 1;
  const start = 100 - div(gap * (count - 1), 2);
  for (let i = 0; i < count; i++) o += motif(kind, start + i * gap, mid, size, p.accent, p.accent);
  return o;
}

// Whole-body backgrounds under the bands.
function ground(kind: string, p: Palette): string {
  let o = "";
  if (kind === "meridians") for (let x = 10; x < 200; x += 18) o += `<rect x="${x}" y="0" width="5" height="260" fill="${p.light}" opacity=".35"/>`;
  if (kind === "diagonal") for (let x = -260; x < 200; x += 22) o += `<path d="M${x} 260L${x + 260} 0" stroke="${p.light}" stroke-width="7" opacity=".3"/>`;
  if (kind === "dots") {
    for (let y = 70, row = 0; y < 260; y += 16, row++) {
      for (let x = row % 2 === 0 ? 6 : 14; x < 200; x += 16) o += `<circle cx="${x}" cy="${y}" r="2.5" fill="${p.light}" opacity=".45"/>`;
    }
  }
  if (kind === "checks") {
    for (let y = 70, row = 0; y < 260; y += 20, row++) {
      for (let x = row % 2 === 0 ? 0 : 20; x < 200; x += 40) o += `<rect x="${x}" y="${y}" width="20" height="20" fill="${p.light}" opacity=".22"/>`;
    }
  }
  return o;
}

function cap(kind: string, id: string, metal: string): string {
  const grad = `url(#${id}m)`;
  let o = `<line x1="100" y1="0" x2="100" y2="48" stroke="#d8d2c4" stroke-width="1.5"/>`;
  o += `<circle cx="100" cy="56" r="8" fill="none" stroke="${metal}" stroke-width="3"/>`;
  if (kind === "ridged") {
    o += `<rect x="84" y="62" width="32" height="20" rx="3" fill="${grad}"/>`;
    for (let x = 88; x < 116; x += 5) o += `<rect x="${x}" y="64" width="2" height="16" fill="#000" opacity=".18"/>`;
  }
  if (kind === "crown") o += `<path d="M82 84L82 68L89 74L95 63L100 72L105 63L111 74L118 68L118 84Z" fill="${grad}"/>`;
  if (kind === "dome") o += `<path d="M84 84C84 66 116 66 116 84Z" fill="${grad}"/><rect x="82" y="80" width="36" height="5" rx="2" fill="${grad}"/>`;
  if (kind === "bow") o += `<rect x="86" y="68" width="28" height="16" rx="3" fill="${grad}"/><path d="M100 70C84 54 72 66 82 74C88 78 96 74 100 70C104 74 112 78 118 74C128 66 116 54 100 70Z" fill="#c62f3b"/><circle cx="100" cy="70" r="4" fill="#9e1f2a"/>`;
  return o;
}

function charm(kind: string, x: number, y: number): string {
  const hang = `<line x1="${x}" y1="${y - 16}" x2="${x}" y2="${y - 8}" stroke="#d8d2c4" stroke-width="1"/>`;
  if (kind === "detective") return hang + `<circle cx="${x}" cy="${y}" r="7" fill="#cfe8ff" fill-opacity=".5" stroke="#e8c468" stroke-width="2.5"/><path d="M${x + 5} ${y + 5}L${x + 11} ${y + 11}" stroke="#e8c468" stroke-width="3.5" stroke-linecap="round"/>`;
  if (kind === "ghost") return hang + `<path d="M${x - 7} ${y + 9}L${x - 7} ${y}C${x - 7} ${y - 10} ${x + 7} ${y - 10} ${x + 7} ${y}L${x + 7} ${y + 9}L${x + 4} ${y + 6}L${x} ${y + 9}L${x - 4} ${y + 6}Z" fill="#f4f1ff"/><circle cx="${x - 3}" cy="${y - 1}" r="1.3" fill="#333"/><circle cx="${x + 3}" cy="${y - 1}" r="1.3" fill="#333"/>`;
  if (kind === "host") return hang + motif("star", x, y, 9, "#f2c14e", "#f2c14e");
  return "";
}

function sparkle(x: number, y: number, s: number): string {
  const q = div(s, 4);
  return `<path d="M${x} ${y - s}L${x + q} ${y - q}L${x + s} ${y}L${x + q} ${y + q}L${x} ${y + s}L${x - q} ${y + q}L${x - s} ${y}L${x - q} ${y - q}Z" fill="#fff8dc"/>`;
}

const SPARKLES: [number, number, number][] = [
  [48, 100, 7],
  [160, 128, 5],
  [150, 210, 6],
  [36, 190, 4],
];

function render(input: Input): string {
  const t = pick(input);
  const p = t.p;
  const id = t.id;
  const glass = t.finish === "glass";
  const gold = t.finish === "gold";
  const metal = gold ? "#f6e3a1" : "#d9d4c7";
  const metalEdge = gold ? "#8a6412" : "#8d8778";
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 300" width="240" height="300">`;
  o += `<defs><clipPath id="${id}c">${SHAPES[t.shape]}</clipPath>`;
  o += `<radialGradient id="${id}h" cx="35%" cy="32%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity="${glass ? ".75" : ".45"}"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${glass ? ".15" : ".38"}"/></radialGradient>`;
  o += `<linearGradient id="${id}m" x1="0" x2="1"><stop offset="0" stop-color="${metalEdge}"/><stop offset=".5" stop-color="${metal}"/><stop offset="1" stop-color="${metalEdge}"/></linearGradient>`;
  if (gold) o += `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a5200"/><stop offset=".45" stop-color="#e9c46a"/><stop offset=".6" stop-color="#fff4cc"/><stop offset="1" stop-color="#8a6412"/></linearGradient>`;
  o += `</defs>`;
  // The card: night sky and a little snow.
  if (!input.bare) {
    o += `<rect width="240" height="300" rx="18" fill="${t.family.bg}"/>`;
    const sr = new Rand("snow", input.seed);
    for (let i = 0; i < 26; i++) o += `<circle cx="${sr.int(240)}" cy="${sr.int(300)}" r="${1 + sr.int(2)}" fill="${t.family.snow}" opacity=".${3 + sr.int(5)}"/>`;
  }
  o += `<g transform="translate(10 -4) scale(1.1)">`;
  o += cap(t.cap, id, metal);
  o += `<g clip-path="url(#${id}c)">`;
  if (glass) {
    // A snow globe: clear glass, a sky tinted by the palette, a snowy hill with trees.
    o += `<rect x="0" y="60" width="200" height="200" fill="${p.base}" fill-opacity=".22"/><rect x="0" y="60" width="200" height="200" fill="#dff1ff" fill-opacity=".14"/>`;
    const gr = new Rand("glass", input.seed);
    for (let i = 0; i < 34; i++) o += `<circle cx="${20 + gr.int(160)}" cy="${90 + gr.int(110)}" r="${1 + gr.int(2)}" fill="#fff" opacity=".9"/>`;
    const trees = 1 + gr.int(3);
    for (let i = 0; i < trees; i++) {
      const x = 70 + i * 30 + gr.int(12);
      const h = 26 + gr.int(16);
      o += `<path d="M${x} ${196 - h}L${x + div(h, 2)} 198L${x - div(h, 2)} 198Z" fill="${p.accent}"/><path d="M${x} ${196 - h}L${x + div(h, 3)} ${186 - div(h, 2)}L${x - div(h, 3)} ${186 - div(h, 2)}Z" fill="#fff" opacity=".85"/>`;
    }
    o += `<path d="M20 206C60 186 140 186 180 206L180 260L20 260Z" fill="#fff"/><path d="M20 206C60 186 140 186 180 206" stroke="#cfe3f5" stroke-width="3" fill="none"/>`;
  } else {
    o += `<rect x="0" y="60" width="200" height="200" fill="${gold ? `url(#${id}g)` : p.base}"/>`;
    o += ground(t.ground, p);
    const [top, bot] = SPAN[t.shape]!;
    let total = 0;
    for (const b of t.bands) total += b.h;
    const gap = div(bot - top - total, t.bands.length + 1);
    let y = top + gap;
    const br = new Rand("bands", input.seed);
    for (const b of t.bands) {
      o += band(br, y, b.h, p, b.kind, b.edging);
      y += b.h + gap;
    }
  }
  if (t.medallion && !glass) {
    const cy = t.shape === "disc" ? 152 : 154;
    o += `<circle cx="100" cy="${cy}" r="25" fill="${p.light}" stroke="${p.accent}" stroke-width="3"/><circle cx="100" cy="${cy}" r="20" fill="none" stroke="${p.accent}" stroke-width="1" stroke-dasharray="2 3"/>`;
    o +=
      t.monogram !== ""
        ? `<text x="100" y="${cy + 9}" text-anchor="middle" font-family="Georgia,serif" font-size="26" font-weight="700" fill="${p.accent === p.light ? p.base : p.accent}">${escapeXml(t.monogram)}</text>`
        : motif("star", 100, cy, 12, p.accent, p.accent);
  }
  o += `<rect x="0" y="60" width="200" height="200" fill="url(#${id}h)"/>`;
  if (glass) o += `<path d="M58 112C66 96 82 88 96 86" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".85"/>`;
  o += `</g>`;
  if (glass) o += `<g fill="none" stroke="#e8f4ff" stroke-width="2.5" opacity=".7">${SHAPES[t.shape]}</g>`;
  if (gold) for (const [x, y, s] of SPARKLES) o += sparkle(x, y, s);
  charmsInOrder(input.charms).forEach((c, i) => {
    const x = 168 - i * 26;
    const y = 236;
    o += `<g transform="translate(${x} ${y}) scale(1.5) translate(${-x} ${-y})">` + charm(c, x, y) + `</g>`;
  });
  o += `</g>`;
  if (!input.bare) {
    o += `<text x="120" y="287" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="9" letter-spacing="2.5" fill="${t.family.snow}" opacity=".75">${occasionLabel(input.occasion)} · ${YEAR}</text>`;
    if (gold || glass) o += `<text x="222" y="24" text-anchor="end" font-family="Helvetica,Arial,sans-serif" font-size="8" letter-spacing="1.5" fill="${gold ? "#e9c46a" : "#cfe8ff"}">${gold ? "GOLD" : "GLASS"}</text>`;
  }
  return o + `</svg>`;
}

function occasionLabel(occasion: string): string {
  return OCCASIONS.get(occasion) ?? "BLIND HAT";
}

function traits(input: Input): Attribute[] {
  const t = pick(input);
  return [
    { key: "Edition", value: String(YEAR) },
    { key: "Occasion", value: occasionLabel(input.occasion) },
    { key: "Finish", value: t.finish },
    { key: "Shape", value: t.shape },
    { key: "Family", value: t.family.name },
    { key: "Palette", value: String(t.palette + 1) },
    { key: "Ground", value: t.ground },
    { key: "Bands", value: String(t.bands.length) },
    { key: "Cap", value: t.cap },
  ];
}

/** The 2026 edition. */
export const y2026: Edition = { year: YEAR, render, traits };
