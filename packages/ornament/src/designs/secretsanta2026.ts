// Secret Santa 2026, in op-art: high-contrast rings, polar checks, ripples and
// waves that bend with the body, with one neon accent. Integer maths only;
// realms/designs/secretsanta2026 must give the same bytes.
import {
  type Attribute,
  type Design,
  type Input,
  type Theme,
  Rand,
  charmsInOrder,
  curvedBand,
  div,
  dot,
  factOf,
  hexPrefix,
  initials,
  pt,
  sha256,
  starPath,
  strokeText,
} from "../toolkit.ts";

const ID = "secret-santa-2026";

/** A palette: two pattern colours, the neon accent, a light and a dark. */
type Pal = readonly [a: string, b: string, neon: string, light: string, dark: string];

interface Family {
  key: string;
  name: string;
  bg: string;
  ink: string;
  pals: readonly Pal[];
}

// The host picks one of these as the round's theme; "Surprise us" lets the round seed pick.
const FAMILIES: readonly Family[] = [
  {
    key: "mono",
    name: "Mono",
    bg: "#f2f2f2",
    ink: "#111111",
    pals: [
      ["#111111", "#f5f5f5", "#ff2d55", "#ffffff", "#000000"],
      ["#f5f5f5", "#111111", "#00e0c6", "#ffffff", "#000000"],
      ["#111111", "#f5f5f5", "#ffd400", "#ffffff", "#000000"],
    ],
  },
  {
    key: "acid",
    name: "Acid",
    bg: "#0a0a0a",
    ink: "#d4ff00",
    pals: [
      ["#ff3cac", "#2b86c5", "#d4ff00", "#ffffff", "#14001f"],
      ["#7a00ff", "#00f5d4", "#ff006e", "#ffffff", "#0b0016"],
      ["#ff6b00", "#1b1b3a", "#00f5ff", "#ffffff", "#000000"],
    ],
  },
  {
    key: "pop",
    name: "Pop",
    bg: "#ffe600",
    ink: "#0049b7",
    pals: [
      ["#ff1d58", "#0049b7", "#ffffff", "#ffffff", "#00163a"],
      ["#0049b7", "#ffffff", "#ff1d58", "#ffffff", "#00163a"],
      ["#00c2a8", "#1d1d1d", "#ff1d58", "#ffffff", "#000000"],
    ],
  },
  {
    key: "ice",
    name: "Ice",
    bg: "#0b1b3a",
    ink: "#9ff3ff",
    pals: [
      ["#e8f6ff", "#2747ff", "#ff4d8d", "#ffffff", "#071233"],
      ["#2747ff", "#9ff3ff", "#ffffff", "#ffffff", "#071233"],
      ["#9ff3ff", "#3b0a8f", "#ff4d8d", "#ffffff", "#12002e"],
    ],
  },
];
// Gold draws its pattern in a metal gradient on near-black.
const GOLD: Pal = ["", "#1b1405", "#fff1b8", "#fff4cc", "#000000"];

interface Shape {
  name: string;
  d: string;
  top: number;
  cy: number;
  bot: number;
}

// Silhouettes in a 240 x 300 card. Bodies sit between y 82 and 280; top is where the cap sits.
const SHAPES: readonly Shape[] = [
  { name: "round", d: '<circle cx="120" cy="170" r="76"/>', top: 94, cy: 170, bot: 246 },
  { name: "disc", d: '<ellipse cx="120" cy="166" rx="86" ry="62"/>', top: 104, cy: 166, bot: 228 },
  { name: "onion", d: "M120 90C138 112 196 126 196 178C196 228 156 252 120 252C84 252 44 228 44 178C44 126 102 112 120 90Z", top: 92, cy: 182, bot: 252 },
  { name: "teardrop", d: "M120 94C168 94 196 130 196 168C196 210 150 236 120 270C90 236 44 210 44 168C44 130 72 94 120 94Z", top: 94, cy: 166, bot: 270 },
  { name: "finial", d: "M120 94C158 94 180 122 178 156C176 194 148 214 136 238L120 274L104 238C92 214 64 194 62 156C60 122 82 94 120 94Z", top: 94, cy: 158, bot: 274 },
  { name: "bell", d: "M120 94C152 94 162 120 164 150C166 190 178 212 198 232C202 240 196 246 186 246L54 246C44 246 38 240 42 232C62 212 74 190 76 150C78 120 88 94 120 94Z", top: 94, cy: 176, bot: 246 },
  { name: "star", d: starPath(120, 176, 94, 48), top: 82, cy: 176, bot: 252 },
  { name: "icicle", d: "M120 94C148 94 162 110 160 132C158 160 142 190 134 226L120 278L106 226C98 190 82 160 80 132C78 110 92 94 120 94Z", top: 94, cy: 140, bot: 278 },
  { name: "lantern", d: "M92 96L148 96C172 96 186 118 186 142L186 204C186 230 172 250 148 250L92 250C68 250 54 230 54 204L54 142C54 118 68 96 92 96Z", top: 96, cy: 173, bot: 250 },
  { name: "egg", d: "M120 94C160 94 186 142 186 186C186 228 158 254 120 254C82 254 54 228 54 186C54 142 80 94 120 94Z", top: 94, cy: 184, bot: 254 },
  { name: "dome", d: "M120 84C124 100 150 110 168 130C190 152 192 196 172 222C160 240 140 248 120 248C100 248 80 240 68 222C48 196 50 152 72 130C90 110 116 100 120 84Z", top: 86, cy: 180, bot: 248 },
];
const shapeEl = (s: Shape, attrs: string): string => (s.d.startsWith("<") ? s.d.slice(0, -2) + " " + attrs + "/>" : `<path d="${s.d}" ${attrs}/>`);

const PATTERNS = ["rings", "checks", "meridians", "ripples", "waves"];
const CAPS = ["ridged", "crown", "dome"];
const OCCASIONS = new Map([["secret-santa", "SECRET SANTA"]]);

// About 1 in 500 glass and 1 in 50 gold, out of 65,536.
const GLASS_BELOW = 131;
const GOLD_BELOW = 131 + 1311;

const THEMES: readonly Theme[] = FAMILIES.map((f) => ({ key: f.key, name: f.name }));

interface Traits {
  family: Family;
  palette: number;
  p: Pal;
  finish: "matte" | "gold" | "glass";
  shape: Shape;
  cap: string;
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
  const roll = r.u16();
  const finish = roll < GLASS_BELOW ? "glass" : roll < GOLD_BELOW ? "gold" : "matte";
  const shape = SHAPES[r.int(SHAPES.length)]!;
  const palette = r.int(family.pals.length);
  const cap = CAPS[r.int(CAPS.length)]!;
  const pattern = PATTERNS[r.int(PATTERNS.length)]!;
  return {
    family,
    palette,
    p: finish === "gold" ? GOLD : family.pals[palette]!,
    finish,
    shape,
    cap,
    pattern,
    ini: initials(input.name),
    id: "o" + hexPrefix(sha256(input.seed), 4) + (input.bare ? "b" : ""),
  };
}

/** The body's pattern, filled with a and b, in a 240 x 300 box clipped to the silhouette. */
function pattern(t: Traits, input: Input, a: string, b: string, neon: string): string {
  const cx = 120;
  const cy = t.shape.cy;
  const pr = new Rand("pattern", input.seed);
  // The name sets the rhythm, so everyone with the same initials shares a stripe width.
  const nr = t.ini !== "" ? new Rand("name", sha256(new TextEncoder().encode(t.ini))) : new Rand("rhythm", input.seed);
  const w = 8 + 2 * nr.int(4);
  let o = "";
  if (t.pattern === "rings") {
    // Eccentric rings: the centre drifts as the rings shrink, which reads as a bulge.
    const dx = pr.int(31) - 15;
    const dy = pr.int(31) - 15;
    for (let k = 0, rad = 150; rad > 4; k++, rad -= w) o += dot(cx + div(dx * (150 - rad), 150), cy + div(dy * (150 - rad), 150), rad, k % 2 === 1 ? b : a);
  } else if (t.pattern === "checks") {
    // Polar checks, each ring turned a little more.
    const twist = pr.int(3);
    for (let ring = 0, ro = 140; ro > 10; ring++, ro -= w + 4) {
      const ri = Math.max(ro - w - 4, 0);
      for (let j = 0; j < 20; j++) {
        if ((j + ring) % 2 === 1) continue;
        const s = j + ring * twist;
        const [x1, y1] = pt(cx, cy, ro, s);
        const [x2, y2] = pt(cx, cy, ro, s + 1);
        const [x3, y3] = pt(cx, cy, ri, s + 1);
        const [x4, y4] = pt(cx, cy, ri, s);
        o += `<path d="M${x1} ${y1}A${ro} ${ro} 0 0 1 ${x2} ${y2}L${x3} ${y3}A${ri} ${ri} 0 0 0 ${x4} ${y4}Z" fill="${a}"/>`;
      }
    }
  } else if (t.pattern === "meridians") {
    // Stripes that bend round the body, crossed by faint latitudes for a woven moiré.
    const n = 7 + pr.int(4);
    const step = div(240, n);
    for (let k = -n; k <= n; k += 2) {
      o += `<path d="M120 ${t.shape.top - 20}Q${cx + k * step} ${cy} 120 ${t.shape.bot + 20}Q${cx + (k + 1) * step} ${cy} 120 ${t.shape.top - 20}Z" fill="${a}"/>`;
    }
    for (let y = t.shape.top + 10; y < t.shape.bot; y += 2 * w) o += curvedBand(y, w, 10, neon, ' opacity=".3"');
  } else if (t.pattern === "ripples") {
    // Zigzag rings.
    const amp = 4 + pr.int(5);
    for (let k = 0, rad = 140; rad > 8; k++, rad -= w) {
      let d = "";
      for (let j = 0; j < 20; j++) {
        const [x, y] = pt(cx, cy, rad + (j % 2 === 1 ? amp : -amp), j + k);
        d += (j === 0 ? "M" : "L") + x + " " + y;
      }
      o += `<path d="${d}Z" fill="${k % 2 === 1 ? b : a}"/>`;
    }
  } else {
    // Waves that swell towards the middle of the body.
    const amp = 8 + pr.int(7);
    const len = 24 + 4 * pr.int(3);
    for (let y = t.shape.top - 6; y < t.shape.bot + w; y += 2 * w) {
      const off = Math.abs(y - cy);
      const h = Math.max(2, amp - div(amp * off, 100));
      let d = `M${-len} ${y}Q${-div(len, 2)} ${y - h} 0 ${y}`;
      for (let x = len; x <= 240 + len; x += len) d += `T${x} ${y}`;
      o += `<path d="${d}" stroke="${a}" stroke-width="${w}" fill="none"/>`;
    }
  }
  return o;
}

function cap(t: Traits, input: Input, metal: string): string {
  const top = t.shape.top;
  const g = `url(#${t.id}m)`;
  // A host's ornament hangs from a neon loop.
  const loop = factOf(input, "hosted") > 0 ? t.p[2] : metal;
  let o = `<line x1="120" y1="0" x2="120" y2="${top - 22}" stroke="#cfc8b8" stroke-width="1.5"/>`;
  // One bead on the thread for every keepsake kept, up to six.
  const beads = Math.min(factOf(input, "kept"), 6);
  for (let i = 0; i < beads; i++) o += dot(120, top - 31 - 9 * i, 4, t.p[2], ' stroke="#000" stroke-width=".8"');
  o += dot(120, top - 16, loop === metal ? 6 : 7, "none", ` stroke="${loop}" stroke-width="${loop === metal ? 3 : 4}"`);
  if (t.cap === "ridged") {
    o += `<rect x="104" y="${top - 11}" width="32" height="16" rx="3" fill="${g}"/>`;
    for (let x = 108; x < 134; x += 5) o += `<rect x="${x}" y="${top - 9}" width="2" height="12" fill="#000" opacity=".2"/>`;
  } else if (t.cap === "crown") {
    o += `<path d="M102 ${top + 4}L102 ${top - 10}L109 ${top - 4}L115 ${top - 15}L120 ${top - 6}L125 ${top - 15}L131 ${top - 4}L138 ${top - 10}L138 ${top + 4}Z" fill="${g}"/>`;
  } else {
    o += `<path d="M104 ${top + 2}C104 ${top - 16} 136 ${top - 16} 136 ${top + 2}Z" fill="${g}"/><rect x="102" y="${top - 1}" width="36" height="6" rx="3" fill="${g}"/>`;
  }
  return o;
}

// Charms hang from the cap on their own threads, so they stay with the ornament in a wreath.
function charms(t: Traits, list: readonly string[]): string {
  const xs = [76, 164, 56];
  const top = t.shape.top;
  let o = "";
  list.forEach((k, i) => {
    const x = xs[i]!;
    const y = top + 30 + i * 8;
    o += `<path d="M120 ${top - 12}Q${div(120 + x, 2)} ${top - 20} ${x} ${y - 12}" stroke="#e6dcc4" stroke-width="1.2" fill="none"/>`;
    if (k === "detective") o += dot(x, y, 9, "#cfe8ff", ' fill-opacity=".55" stroke="#f2c14e" stroke-width="3"') + `<path d="M${x + 6} ${y + 6}L${x + 14} ${y + 14}" stroke="#f2c14e" stroke-width="4.5" stroke-linecap="round"/>`;
    if (k === "ghost") o += `<path d="M${x - 9} ${y + 11}L${x - 9} ${y}C${x - 9} ${y - 13} ${x + 9} ${y - 13} ${x + 9} ${y}L${x + 9} ${y + 11}L${x + 5} ${y + 7}L${x} ${y + 11}L${x - 5} ${y + 7}Z" fill="#f4f1ff" stroke="#c9c2e8" stroke-width="1"/>` + dot(x - 3, y - 1, 2, "#333") + dot(x + 3, y - 1, 2, "#333");
    if (k === "host") o += `<path d="${starPath(x, y, 12, 5)}" fill="#f2c14e" stroke="#a87a00" stroke-width="1"/>`;
  });
  return o;
}

const SPARKLES: readonly (readonly [number, number, number])[] = [
  [52, 120, 9],
  [184, 150, 6],
  [170, 232, 8],
  [40, 214, 5],
  [196, 100, 5],
];

function render(input: Input): string {
  const t = pick(input);
  const s = t.shape;
  const id = t.id;
  const gold = t.finish === "gold";
  const glass = t.finish === "glass";
  const [pa, pb, neon, , dark] = t.p;
  const metal = gold ? "#c9a227" : "#9c968a";
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 300" width="240" height="300">`;
  o += `<defs><clipPath id="${id}c">${shapeEl(s, "")}</clipPath>`;
  o += `<radialGradient id="${id}h" cx="34%" cy="30%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity="${glass ? ".7" : ".5"}"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".75" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${glass ? ".2" : ".45"}"/></radialGradient>`;
  o += `<linearGradient id="${id}m" x1="0" x2="1"><stop offset="0" stop-color="${gold ? "#8a6412" : "#6f6a5e"}"/><stop offset=".5" stop-color="${gold ? "#fff1b8" : "#e4dfd2"}"/><stop offset="1" stop-color="${gold ? "#8a6412" : "#6f6a5e"}"/></linearGradient>`;
  if (gold) o += `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a5200"/><stop offset=".35" stop-color="#e9c46a"/><stop offset=".5" stop-color="#fffbe6"/><stop offset=".65" stop-color="#e9c46a"/><stop offset="1" stop-color="#8a6412"/></linearGradient>`;
  o += `</defs>`;
  if (!input.bare) {
    o += `<rect width="240" height="300" rx="18" fill="${t.family.bg}"/>`;
    const sr = new Rand("snow", input.seed);
    for (let i = 0; i < 22; i++) o += dot(sr.int(240), sr.int(300), 1 + sr.int(2), t.family.ink, ` opacity=".${2 + sr.int(4)}"`);
  }
  o += cap(t, input, metal);
  if (s.name === "bell") o += dot(120, s.bot + 8, 9, metal, ' stroke="#00000040" stroke-width="1"');
  o += `<g clip-path="url(#${id}c)">`;
  if (glass) {
    // Clear glass: the pattern etched in white over a faint tint, the card showing through.
    o += `<rect x="0" y="0" width="240" height="300" fill="${pa}" opacity=".25"/>`;
    o += `<g opacity=".5">${pattern(t, input, "#ffffff", pa, "#ffffff")}</g>`;
  } else {
    o += `<rect x="0" y="0" width="240" height="300" fill="${pb}"/>`;
    o += pattern(t, input, gold ? `url(#${id}g)` : pa, pb, neon);
  }
  // The neon accent: the member's initials in a target, or a bare target.
  const cy = s.cy;
  if (t.ini !== "") {
    o += dot(120, cy, 24, dark) + dot(120, cy, 24, "none", ` stroke="${neon}" stroke-width="3"`);
    const k = Array.from(t.ini).length === 1 ? 6 : 4;
    o += strokeText(t.ini, 120, cy - 3 * k, k, neon, String(k));
  } else {
    o += dot(120, cy, 10, neon) + dot(120, cy, 16, "none", ` stroke="${neon}" stroke-width="2"`);
  }
  o += shapeEl(s, `fill="url(#${id}h)"`);
  o += `<path d="M78 ${s.top + 34}C86 ${s.top + 20} 100 ${s.top + 14} 112 ${s.top + 12}" stroke="#fff" stroke-width="6" stroke-linecap="round" fill="none" opacity="${glass ? ".85" : ".55"}"/>`;
  o += `</g>`;
  o += shapeEl(s, glass ? 'fill="none" stroke="#e8f4ff" stroke-width="2.5" opacity=".8"' : 'fill="none" stroke="#00000033" stroke-width="1.5"');
  if (gold) {
    for (const [x, y, k] of SPARKLES) {
      const q = div(k, 4);
      o += `<path d="M${x} ${y - k}L${x + q} ${y - q}L${x + k} ${y}L${x + q} ${y + q}L${x} ${y + k}L${x - q} ${y + q}L${x - k} ${y}L${x - q} ${y - q}Z" fill="#fff8dc"/>`;
    }
  }
  o += charms(t, charmsInOrder(input.charms));
  if (!input.bare) {
    o += `<g transform="translate(120 280) scale(.65)" opacity=".8">${strokeText(occasionLabel(input.occasion) + " 2026", 0, 0, 2, t.family.ink, "2")}</g>`;
    if (gold || glass) o += `<rect x="186" y="9" width="52" height="18" rx="9" fill="#000" opacity=".55"/><g transform="translate(212 14) scale(.65)">${strokeText(gold ? "GOLD" : "GLASS", 0, 0, 2, gold ? "#e9c46a" : "#cfe8ff", "2.2")}</g>`;
  }
  return o + `</svg>`;
}

function occasionLabel(occasion: string): string {
  return OCCASIONS.get(occasion) ?? "BLIND HAT";
}

function traits(input: Input): Attribute[] {
  const t = pick(input);
  return [
    { key: "Design", value: ID },
    { key: "Occasion", value: occasionLabel(input.occasion) },
    { key: "Finish", value: t.finish },
    { key: "Theme", value: t.family.name },
    { key: "Palette", value: String(t.palette + 1) },
    { key: "Shape", value: t.shape.name },
    { key: "Pattern", value: t.pattern },
    { key: "Cap", value: t.cap },
  ];
}

/** Secret Santa 2026, in op-art. */
export const secretSanta2026: Design = { id: ID, kind: "keepsake", themes: THEMES, render, traits };
