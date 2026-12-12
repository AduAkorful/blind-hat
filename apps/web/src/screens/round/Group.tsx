// `/r/<id>/group`: the rounds played by the same people as this one, each with its circle as far as it was revealed, and a way to run it again.
import { groupOf, isDetective } from "@blind-hat/client";
import { useRead, useRound, useServices, useWallet } from "../../app/context.tsx";
import { hasGroup } from "../../app/hats.ts";
import { Link, navigate } from "../../app/route.tsx";
import { activeOf, memberOf, nameOf } from "../../app/stage.ts";
import { Button } from "../../ui/parts/Button.tsx";
import { CircleList } from "../../ui/parts/Circle.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Details, Panel, Small } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { occasionWords, problemWords } from "../../ui/words.ts";
import { WalletCorner } from "../WalletCorner.tsx";
import { slotsOf } from "./Exchange.tsx";
import { eyebrowOf } from "./RoundBits.tsx";

export function GroupScreen({ id }: { id: number }) {
  const sv = useServices();
  const me = useWallet().address;
  const r = useRound(id);
  const round = r.value;
  const all = useRead(me && round ? `group:${me}:${id}` : null, () => sv.reads.walletRoundViews(me!));
  const designs = useRead("designs", () => sv.reads.designs());

  if (!round)
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow={`Hat ${id}`}
        title={r.error ? "This hat can't be shown" : "Finding your group…"}
        lede={r.error ? problemWords(r.error) : undefined}
        foot={r.error ? <Link to="/">Back to the start</Link> : undefined}
      />
    );
  if (!me || !memberOf(round, me) || memberOf(round, me)?.out)
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow={eyebrowOf(round)}
        title="This group is for the people in it"
        lede={me ? "This wallet didn't play in this round." : "Connect the wallet you played this round with."}
        foot={<Link to={`/r/${id}`}>Go to the round</Link>}
      />
    );

  // Rounds the wallet is in; this one is always among them, even if the list could not be read.
  // Rounds still in play have no circle to show yet; only this one and finished ones count.
  const group = groupOf(round, all.value?.rounds ?? [round]).filter((g) => g.id === id || g.phase === "Finished");
  const everyone = activeOf(round).filter((m) => group.every((g) => activeOf(g).some((x) => x.addr === m.addr)));
  const label = (key: string): string => designs.value?.occasions.find((o) => o.key === key)?.label ?? key;
  const again = group.find(hasGroup);

  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={eyebrowOf(round)}
      title="The same people, again"
      lede={
        group.length === 1
          ? "This is your first hat together. Run it again to keep the group going."
          : `${group.length} hats with mostly the same people.${everyone.length ? ` In every one: ${everyone.map((m) => nameOf(round, m.addr)).join(", ")}.` : ""}`
      }
      foot={
        again ? (
          <Button onClick={() => navigate(`/new#again=${again.id}`)}>Run it again</Button>
        ) : (
          <Button kind="secondary" onClick={() => navigate(`/r/${id}`)}>
            Back to the round
          </Button>
        )
      }
      side={<Small>Run it again starts a new hat with the same people, rules and look, and new dates. You host it.</Small>}
    >
      {all.error ? <Small>{problemWords(all.error)} Showing this hat only.</Small> : null}
      {all.loading && !all.value ? <Small>Reading your other hats…</Small> : null}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap-m)" }}>
        {group.map((g) => {
          const named = activeOf(g).filter((m) => isDetective(g, m.addr)).length;
          return (
            <Panel key={g.id} label={label(g.occasion)} aside={g.id === id ? "This hat" : undefined}>
              <Link to={`/r/${g.id}`}>{g.title || `Hat ${g.id}`}</Link>
              <Details
                rows={[
                  ["Exchange day", dateLine(g.exchangeAt)],
                  ["People", String(activeOf(g).length)],
                  ...(g.revealAt !== 0 ? ([[`Named their ${occasionWords(g.occasion).giver}`, String(named)]] as [string, string][]) : []),
                ]}
              />
              <CircleList slots={slotsOf(g, me)} />
            </Panel>
          );
        })}
      </div>
      <Small>Cards nobody has revealed stay hidden here too.</Small>
    </Screen>
  );
}
