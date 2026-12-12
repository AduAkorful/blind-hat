// `/r/<id>/check`: the checker, run in this browser. Every shuffle and every
// opened card is listed first, then ticked as its proof is read.
import type { CheckItem, CheckLine } from "@blind-hat/client";
import { useEffect, useState } from "react";
import { useNow, useRound, useServices } from "../../app/context.tsx";
import { Link } from "../../app/route.tsx";
import { howPath } from "../../app/routes.ts";
import { shortAddress } from "../../app/stage.ts";
import { startCheck } from "../../platform/check.ts";
import { Button } from "../../ui/parts/Button.tsx";
import { Panel, Small } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { problemWords } from "../../ui/words.ts";
import { RoundCorner, eyebrowOf } from "./RoundBits.tsx";
import { WalletCorner } from "../WalletCorner.tsx";
import c from "./check.module.css";
import s from "./round.module.css";

type Run = { state: "reading" | "checking" | "done"; plan: CheckItem[]; lines: CheckLine[]; evidence: string | null; problem: string | null };

const START: Run = { state: "reading", plan: [], lines: [], evidence: null, problem: null };

const DID = { join: "shuffled in", mix: "shuffled again", leave: "took their card out" } as const;
const did = (i: CheckItem): string => (i.kind === "open" ? "opened their card" : DID[i.what]);
const keyOf = (i: CheckItem): string => (i.kind === "open" ? `open/${i.who}` : `change/${i.step}`);
const MARK = { ok: "✓", failed: "✕", unchecked: "?" } as const;

function useCheck(id: number): Run & { again: () => void } {
  const sv = useServices();
  const [run, set] = useState<Run>(START);
  const [n, bump] = useState(0);
  useEffect(() => {
    set(START);
    return startCheck(sv.cfg, id, {
      onPlan: (plan) => set((r) => ({ ...r, state: "checking", plan })),
      onLine: (line) => set((r) => ({ ...r, lines: [...r.lines, line] })),
      onDone: (evidence) => set((r) => ({ ...r, state: "done", evidence })),
      onError: (e) => set((r) => ({ ...r, state: "done", problem: problemWords(e) })),
    });
  }, [sv, id, n]);
  return { ...run, again: () => bump((x) => x + 1) };
}

function save(text: string, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast("Evidence saved.");
}

const took = (ms: number): string => (ms < 100 ? "under 0.1 s" : `${(ms / 1000).toFixed(1)} s`);
const count = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export function CheckScreen({ id }: { id: number }) {
  const round = useRound(id).value;
  const now = useNow();
  const run = useCheck(id);
  const { plan, lines } = run;
  const results = new Map(lines.map((l) => [keyOf(l), l]));
  const failed = lines.filter((l) => l.state === "failed").length;
  const unchecked = lines.filter((l) => l.state === "unchecked").length;
  const going = run.state !== "done";

  let title: string;
  let text: string;
  if (run.state === "reading") [title, text] = ["Reading the round…", "Finding every shuffle and opened card on the chain."];
  else if (run.state === "checking") [title, text] = ["Checking…", "Each shuffle takes a second or so, longer in a big group. You can leave this page at any time."];
  else if (run.problem) [title, text] = ["The check stopped", run.problem];
  else if (plan.length === 0) [title, text] = ["Nothing to check yet", "Nobody has shuffled in. Come back once there are names in the hat."];
  else if (failed) [title, text] = [count(failed, "proof doesn't hold", "proofs don't hold"), round && now >= round.exchangeAt ? "Exchange day has come, so the chain no longer takes cards out. The evidence still shows what went wrong." : "Download the evidence and anyone can send it to the chain, which checks that part again itself. Blind Hat's checker does this on its own when it is running."];
  else if (unchecked) [title, text] = [count(unchecked, "check couldn't run", "checks couldn't run"), "The network didn't give back everything they need. That says nothing against those cards. Try again in a moment."];
  else [title, text] = ["Every proof holds", "No card was swapped, added or dropped, and every opened card gave its true piece."];

  return (
    <Screen
      layout="wide"
      corner={round ? <RoundCorner round={round} /> : <WalletCorner />}
      eyebrow={round ? eyebrowOf(round) : `Hat ${id}`}
      title={
        <>
          Check it <em>yourself</em>
        </>
      }
      lede="Your browser reads every shuffle and every opened card from the chain and checks each proof, the same way the checker does. Nothing is sent."
      side={
        <div className={s.stack}>
          <Panel label="Result" aside={plan.length ? `${lines.length} of ${plan.length}` : undefined}>
            <div role="status">
              <p className={failed ? `${c.result} ${c.bad}` : c.result}>{title}</p>
              <p className={s.rules}>{text}</p>
            </div>
            {run.evidence ? (
              <Button small onClick={() => save(run.evidence!, `blind-hat-${id}-evidence.json`)}>
                Download the evidence
              </Button>
            ) : null}
            {going ? null : (
              <Button kind="secondary" small onClick={run.again}>
                Check again
              </Button>
            )}
          </Panel>
          <Small>A shuffle's proof shows the same cards came out as went in, without showing their order. An opened card's proof shows the piece is real, without showing whose name it helps to read.</Small>
          <div className={s.links}>
            <Link to={howPath(round?.occasion ?? null)}>How nobody can peek</Link>
            <Link to={`/r/${id}`}>Back to the round</Link>
          </div>
        </div>
      }
    >
      {plan.length ? (
        <ol className={c.list} aria-label="Checks" aria-busy={going}>
          {plan.map((item) => {
            const l = results.get(keyOf(item));
            // The one being checked now is the first without a result.
            const current = !l && going && item === plan[lines.length];
            return (
              <li key={keyOf(item)} className={[c.row, l ? c[l.state] : "", current ? c.current : ""].join(" ")}>
                <span className={c.mark} aria-hidden="true">
                  {l ? MARK[l.state] : ""}
                </span>
                <span className={c.what}>
                  <span className={c.name}>{item.name === item.who ? shortAddress(item.who) : item.name}</span> {did(item)}
                  {l?.state === "failed" ? <span className={c.why}>This doesn't match its proof.</span> : null}
                </span>
                <span className={c.time}>{l ? (l.state === "ok" ? took(l.ms) : l.state === "unchecked" ? "Couldn't check" : "") : current ? "Checking…" : going ? "Waiting" : "Not checked"}</span>
                {l?.state === "ok" ? <span className="visually-hidden">Proof holds</span> : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </Screen>
  );
}
