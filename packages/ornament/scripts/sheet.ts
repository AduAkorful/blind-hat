// Writes a self-contained HTML sample sheet drawn by the real generator, for
// reviewing the art: ten rounds of ten, one round's wreath, the rare finishes,
// monograms and charms. Same sheet seed, same page.
// Run: npm run sheet -w @blind-hat/ornament -- [out.html] [sheet seed]
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { sha256 } from "@noble/hashes/sha2.js";
import { type Charm, type Input, escapeXml, y2026 } from "../src/index.ts";

// npm runs this inside the package; INIT_CWD is where the command was typed.
const out = process.argv[2] ? resolve(process.env.INIT_CWD ?? process.cwd(), process.argv[2]) : join(tmpdir(), "blind-hat-ornaments.html");
const sheetSeed = process.argv[3] ?? "sheet";
const seedOf = (...parts: (string | number)[]): Uint8Array => sha256(new TextEncoder().encode([sheetSeed, ...parts].join("/")));

const NAMES = ["Ada Lovelace", "Kwame Mensah", "élodie", "🎅 claus", "Grace Hopper"];
const CHARM_SETS: Charm[][] = [["detective"], ["ghost"], ["host"], ["detective", "host"]];

const member = (round: number, m: number, over: Partial<Input> = {}): Input => ({
  seed: seedOf("member", round, m),
  roundSeed: seedOf("round", round),
  name: m % 4 === 1 ? NAMES[(round + m) % NAMES.length]! : "",
  occasion: "secret-santa",
  charms: m % 3 === 2 ? CHARM_SETS[(round + m) % CHARM_SETS.length]! : [],
  bare: false,
  ...over,
});

const finish = (input: Input) => y2026.traits(input).find((a) => a.key === "Finish")!.value;
const titleOf = (input: Input) => escapeXml(y2026.traits(input).map((a) => `${a.key}: ${a.value}`).join("\n"));
const cell = (input: Input) => `<figure title="${titleOf(input)}">${y2026.render(input)}</figure>`;

// Ten rounds of ten at the real odds.
let gold = 0;
let glass = 0;
let bytes = 0;
const rounds: string[] = [];
for (let r = 0; r < 10; r++) {
  const row: string[] = [];
  for (let m = 0; m < 10; m++) {
    const input = member(r, m);
    if (finish(input) === "gold") gold++;
    if (finish(input) === "glass") glass++;
    bytes += y2026.render(input).length;
    row.push(cell(input));
  }
  const family = y2026.traits(member(r, 0)).find((a) => a.key === "Family")!.value;
  rounds.push(`<div class="round"><div class="label">Round ${r + 1}<b>${family}</b></div>${row.join("")}</div>`);
}

// The first round, bare, hung around a wreath.
const wreath: string[] = [];
for (let m = 0; m < 10; m++) {
  const angle = (m / 10) * 2 * Math.PI - Math.PI / 2;
  const x = 260 + Math.cos(angle) * 190 - 48;
  const y = 260 + Math.sin(angle) * 190 - 60;
  wreath.push(`<div class="hang" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px">${y2026.render(member(0, m, { bare: true }))}</div>`);
}

// Rare finishes found by search, so the sheet always shows them.
const rare = (want: string, count: number) => {
  const found: string[] = [];
  for (let i = 0; found.length < count; i++) {
    const input = member(100, i);
    if (finish(input) === want) found.push(cell(input));
  }
  return found.join("");
};

const monograms = NAMES.map((name, i) => cell(member(200, i, { name, charms: [] })));
const charms = [[], ["detective"], ["ghost"], ["host"], ["detective", "ghost", "host"]].map((c, i) => cell(member(300, i, { charms: c as Charm[] })));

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
  figure { margin: 0; }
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
<h1>Ornament sheet — 2026 edition</h1>
<p>Sheet seed <b>${escapeXml(sheetSeed)}</b>. Drawn by @blind-hat/ornament, which the realm matches byte for byte. ${gold} gold and ${glass} glass in this hundred at the real odds; an average of ${Math.round(bytes / 100)} bytes per ornament. Hover an ornament for its traits.</p>
<h2>Ten rounds of ten</h2>
${rounds.join("\n")}
<h2>One round's wreath</h2>
<div class="wreath">${wreath.join("")}</div>
<h2>Gold</h2>
<div class="row">${rare("gold", 5)}</div>
<h2>Glass</h2>
<div class="row">${rare("glass", 3)}</div>
<h2>Monograms</h2>
<div class="row">${monograms.join("")}</div>
<h2>Charms</h2>
<div class="row">${charms.join("")}</div>
</main>
</body>
</html>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`wrote ${out}`);
