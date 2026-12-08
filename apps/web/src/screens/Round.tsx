import { useRound, useWallet } from "../app/context.tsx";
import { Link } from "../app/route.tsx";
import { DateLine } from "../ui/parts/DateLine.tsx";
import { type Seat, DealtTable } from "../ui/parts/DealtTable.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { DATE_LABELS, problemWords } from "../ui/words.ts";
import s from "./Round.module.css";
import { WalletCorner, shortAddress } from "./WalletCorner.tsx";

/**
 * `/r/<id>`: for now the round's name, dates and table, read live from the chain.
 * The member's and the host's screens replace this in the next slices; an
 * invitation key in the fragment is kept for them, unread.
 */
export function RoundScreen({ id }: { id: number; link: string | null }) {
  const r = useRound(id);
  const me = useWallet().address;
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

  const inHat = round.members.filter((m) => m.out === "");
  const seats: Seat[] = [
    ...inHat.map((m) => ({ key: m.addr, name: m.name || shortAddress(m.addr), state: m.done ? ("sealed" as const) : ("checking" as const), you: m.addr === me })),
    ...round.invited
      .filter((i) => !round.members.some((m) => m.addr === i.addr))
      .map((i) => ({ key: i.addr, name: shortAddress(i.addr), state: "invited" as const, you: i.addr === me })),
  ];

  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow={`Hat ${round.id}`}
      title={round.title}
      lede={round.rules || undefined}
      art={<DealtTable seats={seats} />}
      side={
        <dl className={s.dates}>
          {(["registerBy", "drawBy", "exchangeAt", "revealAt"] as const)
            .filter((k) => round[k] > 0)
            .map((k) => (
              <div key={k}>
                <dt className="visually-hidden">{DATE_LABELS[k]}</dt>
                <dd>
                  <DateLine label={DATE_LABELS[k]} at={round[k]} />
                </dd>
              </div>
            ))}
        </dl>
      }
    />
  );
}
