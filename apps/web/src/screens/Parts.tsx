// `/parts`, served by `vite dev` only: every shared part on one page, to check
// them at each width, with the keyboard and with reduced motion.
import { type Input, birthday2026, secretSanta2026 } from "@blind-hat/ornament";
import { useEffect, useState } from "react";
import { InHat } from "../ui/parts/InHat.tsx";
import { Paper } from "../ui/parts/Paper.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { DateLine } from "../ui/parts/DateLine.tsx";
import { DealtTable, type Seat } from "../ui/parts/DealtTable.tsx";
import { Ornament } from "../ui/parts/Ornament.tsx";
import { ProofPips } from "../ui/parts/ProofPips.tsx";
import { PublicNote } from "../ui/parts/PublicNote.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { Slip } from "../ui/parts/Slip.tsx";
import { Sheet } from "../ui/parts/Sheet.tsx";
import { toast } from "../ui/parts/Toast.tsx";
import { occasionWords, problemWords } from "../ui/words.ts";
import s from "./Parts.module.css";

const bytes = (k: number) => Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + k * 11) & 255);

const practice = (design: string, theme: string, k: number): Input => ({
  seed: bytes(k),
  roundSeed: bytes(k + 1),
  name: "You",
  occasion: design === birthday2026.id ? "birthday" : "secret-santa",
  design,
  theme,
  award: "",
  title: "Practice round",
  charms: ["detective"],
  facts: [],
  bare: false,
});

const SEATS: Seat[] = [
  { key: "a", name: "Ama Mensah", state: "sealed" },
  { key: "b", name: "Kojo", state: "sealed", you: true },
  { key: "c", name: "Efua B.", state: "checking", fresh: true },
  { key: "d", name: "Yaw", state: "sealed" },
  { key: "e", name: "Nana Akua", state: "sealed" },
  { key: "f", name: "g1x7…9k2d", state: "invited" },
];

const AT = Date.UTC(2026, 11, 18, 18, 0) / 1000;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={s.section}>
      <h2 className={s.h}>{title}</h2>
      {children}
    </section>
  );
}

export default function Parts() {
  const [open, setOpen] = useState(false);
  const [pips, setPips] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [crash, setCrash] = useState(false);
  if (crash) throw new Error("A part broke on purpose");

  useEffect(() => {
    const t = setInterval(() => setPips((n) => (n >= 80 ? 0 : n + 1)), 120);
    return () => clearInterval(t);
  }, []);

  return (
    <Screen layout="center" eyebrow="Shared parts" title="The hat, piece by piece" lede="Each part as the screens use it.">
      <Section title="Buttons">
        <Button>Open my card</Button>
        <Button kind="secondary">Add to calendar</Button>
        <Button busy="Shuffling…">Shuffle in</Button>
        <Button kind="link">See the check</Button>
        <div className={s.row}>
          <Button small>Approve</Button>
          <Button kind="secondary" small>
            Decline
          </Button>
        </div>
      </Section>

      <Section title="Hat, slip and paper">
        <InHat>
          <Slip open={open} onOpen={() => setOpen(true)} label="Unfold the card to see your person">
            <span>you give to</span>
            <strong>Ama</strong>
          </Slip>
          <Button kind="secondary" small onClick={() => setOpen(false)}>
            Fold it again
          </Button>
        </InHat>
        <Paper className={s.paper}>
          <p className={s.eb}>{occasionWords("secret-santa").yourGiver} is waiting</p>
          <p className={s.name}>Ama</p>
        </Paper>
      </Section>

      <Section title="Proof pips">
        <ProofPips done={pips} />
      </Section>

      <Section title="Dealt table">
        <DealtTable seats={SEATS} />
      </Section>

      <Section title="Ornaments">
        <div className={s.row}>
          <Ornament input={practice(secretSanta2026.id, "acid", 1)} alt="A practice ornament, op-art in acid colours" size={180} />
          <Ornament input={practice(birthday2026.id, "pastel", 2)} alt="A practice birthday ornament in pastel" size={180} />
        </div>
      </Section>

      <Section title="Dates and notes">
        <DateLine label="Exchange day" at={AT} />
        <DateLine label="Open your card by" at={AT} time />
        <PublicNote>Your name and wish are public</PublicNote>
      </Section>

      <Section title="Sheet and toast">
        <Button kind="secondary" onClick={() => setSheet(true)}>
          Open a sheet
        </Button>
        <Button kind="secondary" onClick={() => toast(problemWords(new Error("The hat changed less than 30 minutes ago. Wait 12 more minutes for the checks.")))}>
          Show a toast
        </Button>
        <Sheet open={sheet} onClose={() => setSheet(false)} title="Take Efua out?">
          <p className={s.p}>Efua's card leaves the hat. The people who joined after them are asked to shuffle in again.</p>
          <Button onClick={() => setSheet(false)}>Take them out</Button>
          <Button kind="secondary" onClick={() => toast("Efua stays in. Nothing was sent.")}>
            Keep them in
          </Button>
        </Sheet>
      </Section>
      <Section title="Crash screen">
        <Button kind="secondary" onClick={() => setCrash(true)}>
          Break this page
        </Button>
      </Section>
    </Screen>
  );
}
