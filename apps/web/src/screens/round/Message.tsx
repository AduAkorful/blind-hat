import { useWallet } from "../../app/context.tsx";
import { navigate } from "../../app/route.tsx";
import { type Stage, shortAddress } from "../../app/stage.ts";
import { ArchFrame } from "../../ui/parts/ArchFrame.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Seal } from "../../ui/parts/Seal.tsx";
import { WalletCorner } from "../WalletCorner.tsx";
import { eyebrowOf, useHost } from "./RoundBits.tsx";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

type Said = { title: string; lede: string };


/** What a person who cannot act in the round is told, and why. */
export function Message({ round, stage }: RoundProps & { stage: Stage }) {
  const me = useWallet().address;
  const { host, Host } = useHost(round);
  const said = wordsFor(stage, { host, Host, me: me ? shortAddress(me) : "your wallet", started: round.startedAt !== 0, registerBy: dateLine(round.registerBy) });
  return (
    <Screen
      corner={<WalletCorner />}
      eyebrow={eyebrowOf(round)}
      title={said.title}
      lede={said.lede}
      art={
        <ArchFrame closed className={s.card}>
          <Seal size={88} broken={stage.kind === "out" || stage.kind === "cancelled"} label="A sealed card" />
        </ArchFrame>
      }
      artFirst
      foot={<Button onClick={() => navigate("/")}>Go to your hats</Button>}
    />
  );
}

function wordsFor(stage: Stage, x: { host: string; Host: string; me: string; started: boolean; registerBy: string }): Said {
  switch (stage.kind) {
    case "cancelled":
      return { title: "This round was called off", lede: `${x.Host} called it off before the draw. Nothing more happens here.` };
    case "link-used":
      return { title: "This link has been used", lede: `Someone has joined with it, or the round has stopped taking names. Ask ${x.host} for a new one.` };
    case "declined":
      return { title: "Your request wasn't approved", lede: `${x.Host} didn't add you to this round. If that's a mistake, ask them to send a new link.` };
    case "not-invited":
      return { title: "This wallet isn't on the list", lede: `${x.Host} hasn't invited ${x.me}. If they meant to, ask them to invite it, or to send you a link.` };
    case "closed":
      return x.started
        ? { title: "The draw began without you", lede: `${x.Host} started the draw before your card was in, so this round goes ahead without you.` }
        : { title: "Names have closed", lede: `This round stopped taking names on ${x.registerBy}.` };
    case "out":
      switch (stage.why) {
        case "left":
          return { title: "You left this round", lede: "Your card came out before the draw. Nobody saw who you would have drawn." };
        case "absent":
          return { title: "You didn't open in time", lede: "The round was drawn again without you, so nobody is left waiting on your card." };
        case "cheated":
          return { title: "Your card was taken out", lede: "A check found that your shuffle didn't match its proof, so the realm took your card out before any card opened." };
        default:
          return { title: "You're no longer in this round", lede: `${x.Host} took your card out before the draw. Nobody saw who you would have drawn.` };
      }
    default:
      return { title: "Nothing to do here", lede: "This round has nothing waiting for you." };
  }
}
