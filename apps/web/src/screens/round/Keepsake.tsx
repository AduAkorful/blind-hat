// `/r/<id>/ornament`: the connected wallet's ornament from a round, large,
// with what makes it theirs, and a way to share a picture of it.
import { designs } from "@blind-hat/ornament";
import { isDetective, shareText } from "@blind-hat/client";
import { useState } from "react";
import { useRound, useWallet } from "../../app/context.tsx";
import { Link, navigate } from "../../app/route.tsx";
import { memberOf, pairOf } from "../../app/stage.ts";
import { Button } from "../../ui/parts/Button.tsx";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { Ornament } from "../../ui/parts/Ornament.tsx";
import { Details, Notice, Small } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { occasionWords, problemWords } from "../../ui/words.ts";
import { sharePicture } from "../../platform/share.ts";
import { WalletCorner } from "../WalletCorner.tsx";
import { useOrnament } from "./Exchange.tsx";
import { eyebrowOf } from "./RoundBits.tsx";

const CHARMS: Record<string, string> = { detective: "Detective", ghost: "Ghost", host: "Host" };
/**
 * The traits a person can see in the picture, in this order. The design's other
 * traits (its occasion, which the page already names, and palette numbers) are
 * for wallets and marketplaces.
 */
const TRAITS = ["Theme", "Finish", "Shape", "Pattern", "Cap"];
const sentence = (v: string): string => (v ? v[0]!.toUpperCase() + v.slice(1).toLowerCase() : v);

export function KeepsakeScreen({ id }: { id: number }) {
  const r = useRound(id);
  const me = useWallet().address;
  const round = r.value;
  const m = round ? memberOf(round, me) : undefined;
  const pic = useOrnament(round, m);
  const [sharing, setSharing] = useState(false);

  if (!round)
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow={`Hat ${id}`}
        title={r.error ? "This hat can't be shown" : "Finding your ornament…"}
        lede={r.error ? problemWords(r.error) : undefined}
        foot={r.error ? <Link to="/">Back to the start</Link> : undefined}
      />
    );
  if (!m || m.keepsake === "")
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow={eyebrowOf(round)}
        title="No ornament here yet"
        lede={
          !me
            ? "Connect the wallet you played this round with."
            : !m
              ? "This wallet didn't play in this round."
              : round.revealAt > 0
                ? "Your ornament is made from exchange day, when you guess or keep it."
                : "Your ornament is made from exchange day, when you keep it."
        }
        foot={<Link to={`/r/${id}`}>Go to the round</Link>}
      />
    );

  const words = occasionWords(round.occasion);
  const input = pic.value?.input;
  const all = input ? (designs.get(input.design)?.traits(input) ?? []) : [];
  const traits = TRAITS.flatMap((key) => all.filter((t) => t.key === key).map((t) => ({ key, value: sentence(String(t.value)) })));
  const charms = input?.charms.map((c) => CHARMS[c] ?? c) ?? [];
  const rows: [string, string][] = [
    ["Name", m.keptName || m.name],
    ...traits.map((t): [string, string] => [t.key, t.value]),
    ["Charms", charms.length ? charms.join(", ") : "None yet"],
    ["Made", dateLine(m.keptAt)],
  ];

  const share = async () => {
    if (!pic.value) return;
    setSharing(true);
    try {
      const kind = isDetective(round, m.addr) ? "detective" : "keepsake";
      // A share never names the person you gave to: only the round, and the picture, which carries your own name.
      const text = shareText(kind, round, location.origin, words.giver);
      const out = await sharePicture(pic.value.svg, `${round.title || `hat-${round.id}`} ornament.png`, text);
      if (out === "saved") toast("Saved a picture of your ornament.");
    } catch (e) {
      toast(problemWords(e));
    } finally {
      setSharing(false);
    }
  };

  const { santa } = pairOf(round, m.addr);
  return (
    <Screen
      layout="split"
      corner={<WalletCorner />}
      eyebrow={eyebrowOf(round)}
      title="Yours, and only yours"
      lede="Drawn from your round's hat and your card, so nobody else's looks like it. It can't be sold or sent on: it's about the person who earned it."
      art={<Ornament svg={pic.value?.svg} alt={`${m.keptName || m.name}'s ornament`} size={300} plinth />}
      artFirst
      foot={
        <>
          <Button onClick={() => void share()} disabled={!pic.value} busy={sharing ? "Getting the picture ready…" : undefined}>
            Share your ornament
          </Button>
          <Button kind="secondary" onClick={() => navigate(`/r/${id}`)}>
            Back to the round
          </Button>
        </>
      }
    >
      {pic.error ? <Notice title="The picture can't be drawn here">{problemWords(pic.error)}</Notice> : null}
      <Details rows={rows} />
      {santa ? null : round.revealAt > 0 ? <Small>Charms can still change until everyone has revealed.</Small> : null}
    </Screen>
  );
}
