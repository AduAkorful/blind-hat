import type { RoundView } from "@blind-hat/chain";
import { flows, linkKeyHex, parseLink } from "@blind-hat/client";
import type { LinkKey } from "@blind-hat/crypto";
import { useEffect, useMemo, useState } from "react";
import { useNow, useRead, useRound, useServices, useWallet } from "../../app/context.tsx";
import { Link } from "../../app/route.tsx";
import { type Stage, stageOf } from "../../app/stage.ts";
import { Screen } from "../../ui/parts/Screen.tsx";
import { occasionWords, problemWords } from "../../ui/words.ts";
import { WalletCorner } from "../WalletCorner.tsx";
import { Connect } from "./Connect.tsx";
import { AskedToLeave, OpenCard, Opened, Person, Restore } from "./Draw.tsx";
import { Again, Join, MixAgain, RecoveryCode } from "./Join.tsx";
import { AskToJoin, Invitation, Requested } from "./Invitation.tsx";
import { Guess, Keep, Night, RevealCard } from "./Exchange.tsx";
import { Message } from "./Message.tsx";
import type { RoundProps } from "./shared.ts";
import { Waiting } from "./Waiting.tsx";
import { HostRoom } from "../host/HostRoom.tsx";

/** Stages that sign something, so they need the wallet connected in this visit. */
const SIGNS: ReadonlySet<Stage["kind"]> = new Set(["join", "again", "mix", "open", "drawn", "asked-to-leave"]);
/** Stages that need this browser to hold the round's secrets. */
const SECRET: ReadonlySet<Stage["kind"]> = new Set(["mix", "open", "drawn", "asked-to-leave"]);
/** After the draw, only reading your person and revealing your card use the secret; guessing, keeping and reveal night's results do not. */
const needsSecret = (st: Stage): boolean => SECRET.has(st.kind) && !(st.kind === "drawn" && (st.phase === "guess" || st.phase === "keep" || st.phase === "night"));

/** `/r/<id>`: whichever screen the round's state and this wallet call for. */
export function RoundScreen({ id, link }: { id: number; link: string | null }) {
  const r = useRound(id);
  const round = r.value;
  if (!round)
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow={`Hat ${id}`}
        title={r.error ? "This hat can't be shown" : "Opening the hat…"}
        lede={r.error ? problemWords(r.error) : undefined}
        foot={r.error ? <Link to="/">Back to the start</Link> : undefined}
      />
    );
  // Another link starts the visit over.
  return <Round key={link ?? ""} round={round} link={link} refresh={r.refresh} />;
}

function Round({ round, link, refresh }: { round: RoundView; link: string | null; refresh: () => void }) {
  const sv = useServices();
  const w = useWallet();
  const now = useNow(15_000);
  // The code is shown once, right after shuffling in, before the round moves on.
  const [code, setCode] = useState<string | null>(null);
  // Set by "Join the draw" or "Ask to join": until then a newcomer sees the invitation.
  const [joining, setJoining] = useState(false);
  // Swapping one wallet for another starts over too; connecting the first one does not.
  const [seen, setSeen] = useState(w.address);
  if (w.address !== seen) {
    setSeen(w.address);
    if (seen !== null) setJoining(false);
  }

  const linkKey = useMemo((): LinkKey | null => {
    if (!link) return null;
    try {
      return parseLink(`/r/${round.id}#k=${link}`)?.key ?? null;
    } catch {
      return null;
    }
  }, [link, round.id]);
  // A damaged key matches no link, so it reads as used.
  const linkHex = linkKey ? linkKeyHex(linkKey) : link ? "damaged" : null;

  const stage = stageOf({ round, me: w.address, link: linkHex, now });
  const ready = w.status === "ready";
  const holds = useRead(ready && needsSecret(stage) ? `holds:${w.address}:${round.id}:${round.step}:${round.redraws}` : null, () =>
    flows.holdsSecrets(sv.app(), round),
  );

  // A hat this wallet is part of is listed in "Your hats", even without the checking service.
  const mine = w.address;
  const involved = mine !== null && (round.host === mine || round.members.some((m) => m.addr === mine) || round.invited.some((i) => i.addr === mine) || round.requests.some((q) => q.addr === mine));
  useEffect(() => {
    if (mine && involved) void sv.reads.remember(mine, round.id);
  }, [sv, mine, involved, round.id]);

  const props: RoundProps = { round, words: occasionWords(round.occasion), refresh, now };

  if (code) return <RecoveryCode {...props} code={code} onDone={() => setCode(null)} />;
  // Anyone not in yet sees the round first, connected or not; connecting comes when they choose to join.
  const newcomer = stage.kind === "invitation" || stage.kind === "ask" || stage.kind === "join";
  if (newcomer && !joining) return <Invitation {...props} byLink={stage.kind === "ask"} onJoin={() => setJoining(true)} />;
  if (!ready && (joining || SIGNS.has(stage.kind))) return <Connect {...props} onBack={newcomer ? () => setJoining(false) : undefined} />;
  if (needsSecret(stage) && holds.value === false) return <Restore {...props} onRestored={holds.again} />;

  switch (stage.kind) {
    case "ask":
      return linkKey ? <AskToJoin {...props} linkKey={linkKey} /> : <Message {...props} stage={{ kind: "link-used" }} />;
    case "requested":
      return <Requested {...props} />;
    case "join":
      return <Join {...props} onRegistered={setCode} />;
    case "again":
      return <Again {...props} why={stage.why} onRegistered={setCode} />;
    case "mix":
      return <MixAgain {...props} />;
    case "waiting":
      return <Waiting {...props} />;
    case "host":
      return <HostRoom {...props} />;
    case "asked-to-leave":
      return <AskedToLeave {...props} />;
    case "open":
      return <OpenCard {...props} />;
    case "opened":
      return <Opened {...props} />;
    case "drawn":
      switch (stage.phase) {
        case "person":
          return <Person {...props} />;
        case "guess":
          return <Guess {...props} />;
        case "keep":
          return <Keep {...props} />;
        case "reveal":
          return <RevealCard {...props} />;
        case "night":
          return <Night {...props} />;
      }
    default:
      return <Message {...props} stage={stage} />;
  }
}
