// `/how`: why nobody can peek, what anyone can see, and what the draw can't
// promise. The one page that may use the built names (proofs, the checker).
import type { ReactNode } from "react";
import { Link, navigate } from "../app/route.tsx";
import { practicePath } from "../app/routes.ts";
import { ArchFrame } from "../ui/parts/ArchFrame.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Panel } from "../ui/parts/Panel.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { Seal } from "../ui/parts/Seal.tsx";
import s from "./How.module.css";
import { WalletCorner } from "./WalletCorner.tsx";

export interface HowProps {
  occasion: string | null;
  /** The round whose invitation led here, and its link key. */
  from: number | null;
  link: string | null;
}

const STEPS: [string, string][] = [
  ["Every card is locked by everyone", "When you put your name in, your browser locks every card in the hat with your own key, adds yours, and shuffles. Each person after you does the same. The order stays secret as long as one person keeps their shuffle to themselves."],
  ["Every shuffle is checked", "Each shuffle comes with a proof that no card was swapped, added or dropped. A checker tests every one, and anyone can run the same check. The chain takes a broken shuffle back out once someone points to it."],
  ["Only you can read your card", "Once the draw starts, everyone sends a piece of their key. Together the pieces show each person one name: the person they give to."],
];

export function How({ occasion, from, link }: HowProps) {
  return (
    <Screen
      layout="split"
      corner={<WalletCorner />}
      eyebrow="How it works"
      title={
        <>
          How nobody <em>can peek</em>
        </>
      }
      lede="There is no list of pairs anywhere, so there is nothing to peek at."
      art={
        <ArchFrame closed className={s.frame}>
          <Seal size={112} label="The Blind Hat seal" />
          <p className={s.line}>Sealed by everyone, checked by anyone</p>
        </ArchFrame>
      }
      foot={
        <>
          {from ? <Button onClick={() => navigate(`/r/${from}${link ? `#k=${link}` : ""}`)}>Back to your invitation</Button> : null}
          <Button kind={from ? "secondary" : "primary"} onClick={() => navigate(practicePath(occasion, from, link))}>
            See it in a practice round
          </Button>
          {from ? null : (
            <p className={s.start}>
              Or <Link to="/new">start a hat</Link> of your own.
            </p>
          )}
        </>
      }
    >
      <ol className={s.steps}>
        {STEPS.map(([title, text]) => (
          <li key={title}>
            <h2 className={s.step}>{title}</h2>
            <p className={s.text}>{text}</p>
          </li>
        ))}
      </ol>
      <Panel label="What anyone can see">
        <Lines>
          <li>The names, wishes, profiles and house rules people type.</li>
          <li>Wallet addresses, and who was invited, asked to join, was let in, joined or was taken out.</li>
          <li>Guesses, and on reveal night who gave to whom, for each card that is revealed.</li>
        </Lines>
        <p className={s.text}>These are on the chain for good, so never type a postal address. Blind Hat never asks for one.</p>
      </Panel>
      <Panel label="What nobody can see">
        <p className={s.text}>Who gives to whom, until reveal night. Each person knows only their own. The host and Blind Hat know no more than anyone else.</p>
      </Panel>
      <Panel label="What it can't promise">
        <Lines>
          <li>If everyone else compares names, yours is the one left over.</li>
          <li>The whole group is one circle, so the person you give to is never the one giving to you.</li>
          <li>Everyone has to come back once to open their card. If someone doesn't, the host draws again without them.</li>
          <li>Someone honest has to run the checks. Blind Hat's checker does, and you can too, from your round's page.</li>
        </Lines>
      </Panel>
    </Screen>
  );
}

const Lines = ({ children }: { children: ReactNode }) => <ul className={s.lines}>{children}</ul>;
