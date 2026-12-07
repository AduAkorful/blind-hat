// Makes the checking service's wallet key and writes it to .env as
// CHECKER_KEY. Prints only the address to fund, never the key.
// Run: npm run key -w @blind-hat/backend
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { addressOf, keyFromHex, keyToHex, newKey, publicKeyOf } from "@blind-hat/chain";

const path = ".env";
const text = existsSync(path) ? readFileSync(path, "utf8") : "";
const existing = /^CHECKER_KEY=(.+)$/m.exec(text)?.[1];
if (existing && !process.argv.includes("--replace")) {
  console.log(`.env already has a CHECKER_KEY for ${addressOf(publicKeyOf(keyFromHex(existing)))}; pass --replace to make a new one.`);
  process.exit(0);
}
const key = newKey();
const line = `CHECKER_KEY=${keyToHex(key)}`;
const next = existing ? text.replace(/^CHECKER_KEY=.*$/m, line) : `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`;
writeFileSync(path, next, { mode: 0o600 });
console.log(`Wrote a new CHECKER_KEY to ${path}. Fund this address before the service can flag or relay:\n${addressOf(publicKeyOf(key))}`);
