// Writes a self-contained HTML sample sheet drawn by the real designs, for
// reviewing the art: Secret Santa 2026 (ten rounds of ten, a wreath, every
// theme, the rare finishes, names, charms and facts), the award medals and the
// birthday design. Same sheet seed, same page.
// Run: npm run sheet -w @blind-hat/ornament -- [out.html] [sheet seed]
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { sha256 } from "@noble/hashes/sha2.js";
import { type Charm, type Design, type Fact, type Input, awards2026, birthday2026, escapeXml, secretSanta2026 } from "../src/index.ts";

// npm runs this inside the package; INIT_CWD is where the command was typed.
const out = process.argv[2] ? resolve(process.env.INIT_CWD ?? process.cwd(), process.argv[2]) : join(tmpdir(), "blind-hat-ornaments.html");
const sheetSeed = process.argv[3] ?? "sheet";
const enc = new TextEncoder();
const seedOf = (...parts: (string | number)[]): Uint8Array => sha256(enc.encode([sheetSeed, ...parts].join("/")));

const NAMES = ["Ada Lovelace", "Kwame Mensah", "élodie", "🎅 claus", "Grace Hopper", "Zoë", "Ŋɔɛ Adjei"];
const CHARM_SETS: Charm[][] = [["detective"], ["ghost"], ["host"], ["detective", "host"]];
const facts = (kept: number, hosted = 0, extra: Fact[] = []): Fact[] => [{ key: "kept", value: kept }, { key: "hosted", value: hosted }, ...extra];

const member = (round: number, m: number, over: Partial<Input> = {}): Input => ({
  seed: seedOf("member", round, m),
  roundSeed: seedOf("round", round),
  name: m % 4 === 1 ? NAMES[(round + m) % NAMES.length]! : "",
  occasion: "secret-santa",
  design: secretSanta2026.id,
  theme: "",
  award: "",
  title: "Office party",
  charms: m % 3 === 2 ? CHARM_SETS[(round + m) % CHARM_SETS.length]! : [],
  facts: facts(1 + ((round + m) % 3), m === 0 ? 1 : 0),
  bare: false,
  ...over,
});

const trait = (d: Design, input: Input, key: string) => d.traits(input).find((a) => a.key === key)?.value ?? "";
const titleOf = (d: Design, input: Input) => escapeXml(d.traits(input).map((a) => `${a.key}: ${a.value}`).join("\n"));
let largest = 0;
const cell = (d: Design, input: Input, caption = "") => {
  const svg = d.render(input);
  largest = Math.max(largest, svg.length);
  return `<figure title="${titleOf(d, input)}">${svg}${caption ? `<figcaption>${escapeXml(caption)}</figcaption>` : ""}</figure>`;
};
const ss = secretSanta2026;

// Ten rounds of ten at the real odds, the round seed picking the theme.
let gold = 0;
let glass = 0;
let bytes = 0;
const rounds: string[] = [];
for (let r = 0; r < 10; r++) {
  const row: string[] = [];
  for (let m = 0; m < 10; m++) {
    const input = member(r, m);
    if (trait(ss, input, "Finish") === "gold") gold++;
    if (trait(ss, input, "Finish") === "glass") glass++;
    bytes += ss.render(input).length;
    row.push(cell(ss, input));
  }
  rounds.push(`<div class="round"><div class="label">Round ${r + 1}<b>${trait(ss, member(r, 0), "Theme")}</b></div>${row.join("")}</div>`);
}

// The first round, bare, hung around a wreath.
const wreath: string[] = [];
for (let m = 0; m < 10; m++) {
  const angle = (m / 10) * 2 * Math.PI - Math.PI / 2;
  const x = 260 + Math.cos(angle) * 190 - 48;
  const y = 260 + Math.sin(angle) * 190 - 60;
  wreath.push(`<div class="hang" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px">${ss.render(member(0, m, { bare: true }))}</div>`);
}

// The host's themes, on the same five members.
const themes = ss.themes.map((th) => `<div class="round"><div class="label">Theme<b>${th.name}</b></div>${[0, 1, 2, 3, 5].map((m) => cell(ss, member(40, m, { theme: th.key }))).join("")}</div>`);

// Rare finishes found by search, so the sheet always shows them.
const rare = (want: string, count: number) => {
  const found: string[] = [];
  for (let i = 0; found.length < count; i++) {
    const input = member(100, i);
    if (trait(ss, input, "Finish") === want) found.push(cell(ss, input));
  }
  return found.join("");
};

const golds = rare("gold", 5);
const glasses = rare("glass", 3);
const names = NAMES.map((name, i) => cell(ss, member(200, i, { name, charms: [] }), name));
const charms = [[], ["detective"], ["ghost"], ["host"], ["detective", "ghost", "host"]].map((c, i) => cell(ss, member(300, i, { charms: c as Charm[] }), c.join(", ") || "no charms"));
const factCells = [
  [0, 0],
  [1, 0],
  [3, 1],
  [6, 4],
].map(([kept, hosted]) => cell(ss, member(400, 0, { facts: facts(kept!, hosted!) }), `kept ${kept}, hosted ${hosted}`));

// The award medals, with growing records.
const award = (key: string, title: string, i: number, value: number, name = "Ada Lovelace"): Input => ({
  ...member(500, i, { name, charms: [], design: awards2026.id, occasion: "", title }),
  seed: seedOf("award", key, i),
  roundSeed: sha256(enc.encode(`blindhat/v1/award\0${key}`)),
  award: key,
  facts: ["kept", "hosted", "watchdog", "spark", "detective"].map((k) => ({ key: k, value })),
});
const awards = [
  ["first-round", "First round", 1],
  ["detective", "Detective", 3],
  ["watchdog", "Watchdog", 1],
  ["host", "Host", 7],
  ["spark", "Spark", 4],
  ["season-2027", "Season 2027", 2],
].map(([key, title, v], i) => cell(awards2026, award(key as string, title as string, i, v as number, i % 2 ? "" : "Ada Lovelace"), key as string));

// The birthday design, across its themes and at the real odds.
const bday = (m: number, over: Partial<Input> = {}) => member(600, m, { occasion: "birthday", design: birthday2026.id, title: "Kofi turns 30", ...over });
const birthdays = [
  ...birthday2026.themes.map((th, i) => cell(birthday2026, bday(i, { theme: th.key, name: NAMES[i]! }), th.name)),
  ...[3, 4, 5, 6, 7, 8, 9].map((m) => cell(birthday2026, bday(m))),
];

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Blind Hat — ornament sheet (${escapeXml(sheetSeed)})</title>
<style>
  body { margin: 0; background: #0c0f14; color: #ece7dc; font: 15px/1.5 system-ui, sans-serif; }
  main { max-width: 1400px; margin: 0 auto; padding: 24px 40px 60px; }
  h1, h2 { font-family: Georgia, serif; font-weight: 600; }
  p { color: #9aa3ad; max-width: 820px; }
  figure { margin: 0; } figcaption { font-size: 12px; color: #9aa3ad; text-align: center; }
  figure svg, .row svg { width: 100%; height: auto; display: block; border-radius: 12px; }
  .round { display: grid; grid-template-columns: 110px repeat(10, 1fr); gap: 8px; align-items: center; margin-bottom: 10px; }
  .label { font-size: 13px; color: #9aa3ad; } .label b { display: block; color: #ece7dc; }
  .row { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 14px; }
  .wreath { position: relative; width: 520px; height: 520px; border-radius: 50%; background: radial-gradient(circle, transparent 52%, #1d3b2a 53%, #2d5a3d 62%, #1d3b2a 71%, transparent 72%); }
  .hang { position: absolute; width: 96px; }
  .hang svg { width: 96px; height: auto; }
</style>
</head>
<body>
<main>
<h1>Ornament sheet</h1>
<p>Sheet seed <b>${escapeXml(sheetSeed)}</b>. Drawn by @blind-hat/ornament, which the realms match byte for byte. Secret Santa 2026: ${gold} gold and ${glass} glass in the hundred below at the real odds, an average of ${Math.round(bytes / 100)} bytes per ornament. Largest SVG on this page: ${largest} bytes. Hover an ornament for its traits.</p>
<h2>Secret Santa 2026 — ten rounds of ten</h2>
${rounds.join("\n")}
<h2>One round's wreath</h2>
<div class="wreath">${wreath.join("")}</div>
<h2>The host's themes</h2>
${themes.join("\n")}
<h2>Gold</h2>
<div class="row">${golds}</div>
<h2>Glass</h2>
<div class="row">${glasses}</div>
<h2>Names</h2>
<div class="row">${names.join("")}</div>
<h2>Charms</h2>
<div class="row">${charms.join("")}</div>
<h2>Facts: keepsakes kept (beads on the thread) and rounds hosted (neon loop)</h2>
<div class="row">${factCells.join("")}</div>
<h2>Awards 2026</h2>
<div class="row">${awards.join("")}</div>
<h2>Birthday 2026</h2>
<div class="row">${birthdays.join("")}</div>
</main>
</body>
</html>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`wrote ${out}; largest SVG ${largest} bytes`);
