#!/usr/bin/env node
// blindhat-check <round id>: re-checks every proof in a round from the public
// record, and prints the Flag call that proves anything that fails.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BlockReader, NoRound, Rpc, blockSource, checkRound, flagCall, readRound, roundRef } from "@blind-hat/chain";
import { type Options, USAGE, UsageError, parseArgs } from "./args.ts";
import { FLAG_GAS, exitCode, gnokeyLine, line, summary, toJson } from "./report.ts";

async function run(o: Options): Promise<number> {
  const rpc = new Rpc(o.rpc);
  const round = await readRound(rpc, o.realm, o.round);
  const ref = roundRef(o.chainId, o.realm, o.round);
  if (!o.json) console.log(`round ${round.id}: ${round.title} (${round.phase}, step ${round.step}, redraw ${round.redraws})`);
  const report = await checkRound(ref, round, blockSource(new BlockReader(rpc), o.realm, o.round), o.json ? undefined : (r) => console.log(line(r)));

  if (o.json) {
    console.log(JSON.stringify(toJson(report), null, 2));
    return exitCode(report);
  }
  console.log(summary(report));

  const failing = [...report.changes, ...report.opens].filter((r) => r.finding);
  if (failing.length > 0) {
    const price = await rpc.gasPrice();
    const feeUgnot = (FLAG_GAS * price.ugnot + price.gas - 1n) / price.gas;
    mkdirSync(o.evidence, { recursive: true });
    console.log("");
    for (const r of failing) {
      const call = flagCall(report.round.id, r);
      if (!call) {
        console.log(`no flag can prove this one: ${r.finding!.why}`);
        continue;
      }
      const prefix = "change" in r ? `step-${r.change.step}` : `open-${r.member.addr}`;
      const l = gnokeyLine(call, { realm: o.realm, rpc: o.rpc, chainId: o.chainId, dir: o.evidence, prefix, feeUgnot });
      for (const f of l.files) writeFileSync(join(o.evidence, f.name), f.text);
      console.log(`To flag it (the realm re-checks this one part; if it fails, the cheat is removed):\n${l.command}\n`);
    }
    console.log(`The long arguments are in ${o.evidence}/. Flags close on exchange day.`);
  }
  return exitCode(report);
}

async function main(): Promise<number> {
  let o: Options | null;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`${e.message}\n\n${USAGE}`);
    return 2;
  }
  if (!o) {
    console.log(USAGE);
    return 0;
  }
  try {
    return await run(o);
  } catch (e) {
    console.error(e instanceof NoRound ? e.message : `blindhat-check: ${(e as Error).message}`);
    return 2;
  }
}

process.exitCode = await main();
