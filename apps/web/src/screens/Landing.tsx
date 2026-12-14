// A stranger's first page. It has to say what this is (a gift draw), show the
// one thing that is different (you see your own name and nothing else), and
// say how a hat goes and what joining takes.
import type { Input } from "@blind-hat/ornament";
import { useState } from "react";
import { navigate } from "../app/route.tsx";
import { InHat } from "../ui/parts/InHat.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Ornament } from "../ui/parts/Ornament.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { Slip } from "../ui/parts/Slip.tsx";
import { DATE_LABELS } from "../ui/words.ts";
import { previewInput } from "./host/HostBits.tsx";
import s from "./Landing.module.css";
import { WalletCorner } from "./WalletCorner.tsx";

export function Landing() {
  return (
    <Screen
      layout="split"
      artRight
      artFirst
      corner={<WalletCorner />}
      eyebrow="Gift swaps, any time of year"
      title="Draw names for gifts. Nobody can peek."
      lede="Names in a hat, online, for four people or more. Each person learns one name: who they buy for. There is no list of pairs, so not even the person who set it up can look."
      art={<Example />}
      foot={
        <>
          <Button onClick={() => navigate("/practice")}>Try a practice round</Button>
          <Button kind="secondary" onClick={() => navigate("/new")}>
            Start a hat
          </Button>
          <p className={s.small}>The practice round takes a minute and needs no wallet.</p>
        </>
      }
      below={<Story />}
    />
  );
}

/** The promise, shown: unfold your own slip on a pile of slips you can't read. */
export function Example() {
  const [open, setOpen] = useState(false);
  return (
    <InHat>
      <Slip size={270} open={open} onOpen={() => setOpen(true)} label="Unfold your slip in this example">
        <span>you buy for</span>
        <strong>Chidi</strong>
      </Slip>
      <p aria-live="polite">{open ? "Only you would see this. Everyone else gets their own." : "An example: this one is yours. Tap it."}</p>
    </InHat>
  );
}

/** A hat in the order it happens, under the dates a round really has. */
const STEPS = [
  [DATE_LABELS.registerBy, "Everyone joins the hat", "Whoever sets it up invites people by wallet address or a single-use link. Each person shuffles a sealed card in."],
  [DATE_LABELS.drawBy, "You learn one name", "Once the draw starts, you come back and open your card: who you buy for, and what they wished for."],
  [DATE_LABELS.exchangeAt, "Give, then guess", "Hand over your gifts. Then say who you think had you."],
  [DATE_LABELS.revealAt, "The circle comes out", "People turn their cards over and everyone watches who gave to whom fill in. A hat can also skip this night."],
] as const;

/** One picture per kind of thing you can keep, so no single occasion stands for the app. */
const KEPT: [string, Input][] = [
  ["Birthday", previewInput("birthday-2026", "birthday", "night")],
  ["A medal", { ...previewInput("awards-2026", "", ""), award: "first-round" }],
  ["Secret Santa", previewInput("secret-santa-2026", "secret-santa", "ice")],
];

/** How a hat goes and what stays with you. `known` leaves out what joining takes, for someone with a wallet. */
export function Story({ known = false }: { known?: boolean }) {
  return (
    <div className={s.story}>
      <section aria-labelledby="goes">
        <h2 id="goes" className={s.heading}>
          How a hat goes
        </h2>
        <ol className={s.steps}>
          {STEPS.map(([date, title, text]) => (
            <li key={date}>
              <p className={s.date}>{date}</p>
              <h3 className={s.step}>{title}</h3>
              <p className={s.text}>{text}</p>
            </li>
          ))}
        </ol>
        <Button kind="link" onClick={() => navigate("/how")}>
          How nobody can peek
        </Button>
      </section>

      <section aria-labelledby="keep" className={s.keep}>
        <div>
          <h2 id="keep" className={s.heading}>
            You keep something from it
          </h2>
          <p className={s.text}>Every hat you finish leaves you a keepsake drawn for its occasion, and there are medals to earn. None of them can be sold or passed on.</p>
        </div>
        <ul className={s.shelf}>
          {KEPT.map(([label, input]) => (
            <li key={label}>
              <Ornament input={input} alt={`An example keepsake: ${label}`} />
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </section>

      {known ? null : (
        <section aria-labelledby="need">
          <h2 id="need" className={s.heading}>
            What joining takes
          </h2>
          <dl className={s.needs}>
            <div>
              <dt>A wallet</dt>
              <dd>Adena, in your browser. The practice round needs none.</dd>
            </div>
            <div>
              <dt>No real money</dt>
              <dd>Blind Hat runs on a gno.land test network. Whoever sets up the hat can send each person what joining costs there.</dd>
            </div>
            <div>
              <dt>One visit after the draw</dt>
              <dd>Everyone has to open their card. If someone never does, the hat is drawn again without them.</dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
