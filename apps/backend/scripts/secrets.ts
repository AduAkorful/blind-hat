// Makes the checking service's secrets for a host such as Render: its wallet key,
// and a SurrealDB user limited to one database. It writes them to .env.render.local
// (gitignored, readable only by you), ready to paste into the host's environment
// settings. It prints the address to fund, never a secret.
//
//   npm run secrets -w @blind-hat/backend -- <surreal-cloud-instance> [database]
//
// The database is named for the chain the service follows (default "onyx"; use "mainnet" for mainnet),
// so two services never share an index.
//
// Needs the `surreal` CLI signed in to Surreal Cloud (SURREAL_BIN to name the binary).
// Run again while the file is there, it keeps the wallet and the password. Once the file is
// deleted it makes new ones, and a running service needs the new settings.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addressOf, keyFromHex, keyToHex, newKey, publicKeyOf } from "@blind-hat/chain";
import { closeSurreal, connectSurreal } from "../src/surreal.ts";

const NS = "blindhat";
const DB = process.argv[3] || "onyx";
const USER = "checker";

const instance = process.argv[2];
if (!instance || !/^[\w-]+$/.test(instance) || !/^[\w-]+$/.test(DB)) {
  console.error("Usage: npm run secrets -w @blind-hat/backend -- <surreal-cloud-instance> [database]");
  process.exit(2);
}

const installed = join(homedir(), ".surrealdb", "surreal");
const bin = process.env.SURREAL_BIN || (existsSync(installed) ? installed : "surreal");
const path = resolve(".env.render.local");
const old = existsSync(path) ? readFileSync(path, "utf8") : "";
const kept = (name: string): string | undefined => new RegExp(`^${name}=(.+)$`, "m").exec(old)?.[1];

const endpoint = spawnSync(bin, ["cloud", "instance", "endpoint", instance], { encoding: "utf8" });
const host = /^wss:\/\/([\w.-]+)\s*$/m.exec(endpoint.stdout ?? "")?.[1];
if (!host) {
  console.error(`Could not find the database instance "${instance}". Is the surreal CLI signed in?`);
  process.exit(1);
}

const key = kept("CHECKER_KEY") ?? keyToHex(newKey());
const password = kept("SURREAL_PASS") ?? randomBytes(32).toString("hex");
const url = `wss://${host}/rpc`;

// Saved before the user is made, so a failure below cannot lose the password.
const text = [`CHECKER_KEY=${key}`, `SURREAL_URL=${url}`, `SURREAL_NS=${NS}`, `SURREAL_DB=${DB}`, `SURREAL_USER=${USER}`, `SURREAL_PASS=${password}`, ""].join("\n");
writeFileSync(path, text, { mode: 0o600 });

// The statements go in through stdin, so the password is not in the process list.
// The CLI also keeps a history.txt of them where it runs: give it a private folder and delete it.
const scratch = mkdtempSync(join(tmpdir(), "blindhat-"));
const sql = `DEFINE NAMESPACE IF NOT EXISTS ${NS}; USE NS ${NS}; DEFINE DATABASE IF NOT EXISTS ${DB}; USE DB ${DB}; DEFINE USER OVERWRITE ${USER} ON DATABASE PASSWORD "${password}" ROLES EDITOR;\n`;
const made = spawnSync(bin, ["cloud", "instance", "sql", instance, "--", "--json", "--hide-welcome"], { input: sql, encoding: "utf8", cwd: scratch });
rmSync(scratch, { recursive: true, force: true });

try {
  const db = await connectSurreal({ url, namespace: NS, database: DB, username: USER, password });
  await closeSurreal(db);
} catch {
  const why = `${made.stdout ?? ""}${made.stderr ?? ""}`.replaceAll(password, "***").trim();
  console.error(`The database login did not work.\n${why}`);
  process.exit(1);
}

console.log(`The database login works, and is limited to ${NS}/${DB} on "${instance}".`);
console.log(`The settings are in ${path}. Paste its contents into the host's environment settings, then delete the file.`);
console.log(`Fund this address so the service can flag and relay:\n${addressOf(publicKeyOf(keyFromHex(key)))}`);
process.exit(0);
