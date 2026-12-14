// A production build must not carry the local-play keys or the parts page,
// even when the environment that built it turned test keys on.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "bh-web-build-"));

afterAll(() => rmSync(out, { recursive: true, force: true }));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
}

// Strings found only in the left-out files.
const MARKERS = ["bh-test-keys", "bh1:testkey", "Copy fund line", "The hat, piece by piece"];

describe("production build", () => {
  it("the markers are really in the sources, so the check below means something", () => {
    const keys = readFileSync(join(root, "src/app/TestKeys.tsx"), "utf8");
    const parts = readFileSync(join(root, "src/screens/Parts.tsx"), "utf8");
    for (const m of MARKERS) expect(keys.includes(m) || parts.includes(m), m).toBe(true);
  });

  it("leaves out the test keys and the parts page", async () => {
    // Vitest runs with NODE_ENV=test, which Vite would read as a development
    // build; `npm run build` runs with it unset, which Vite makes production.
    const before = { keys: process.env.VITE_TEST_KEYS, node: process.env.NODE_ENV };
    process.env.VITE_TEST_KEYS = "1";
    process.env.NODE_ENV = "production";
    try {
      await build({ root, mode: "production", logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
    } finally {
      for (const [k, v] of [["VITE_TEST_KEYS", before.keys], ["NODE_ENV", before.node]] as const)
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    const all = files(out);
    expect(all.some((f) => f.endsWith(".js"))).toBe(true);
    for (const f of all) {
      if (!/\.(js|css|html)$/.test(f)) continue;
      const text = readFileSync(f, "utf8");
      for (const m of MARKERS) expect(text.includes(m), `${m} in ${f}`).toBe(false);
    }
  }, 120_000);
});
