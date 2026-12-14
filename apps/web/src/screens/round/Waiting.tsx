import { flows } from "@blind-hat/client";
import { useState } from "react";
import { useRead, useServices, useWallet } from "../../app/context.tsx";
import { Link } from "../../app/route.tsx";
import { activeOf, seatsOf } from "../../app/stage.ts";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { DealtTable } from "../../ui/parts/DealtTable.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { Panel } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { problemWords } from "../../ui/words.ts";
import { CalendarButton, HatNotice, RoundCorner, RoundDates, RoundRules, eyebrowOf, useHost } from "./RoundBits.tsx";
import { RecoveryCode } from "./Join.tsx";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

/**
 * The waiting room: the hat as slips of paper, each sealed once checked.
 */
export function Waiting(props: RoundProps) {
  const { round, now } = props;
  const sv = useServices();
  // For a join that landed though the page said it hadn't, or a code that was never saved.
  const [code, setCode] = useState<string | null>(null);
  const { host } = useHost(round);
  const me = useWallet().address;
  // Read the checks again every half minute while the page is open.
  const checks = useRead(`checks:${round.id}:${round.step}:${Math.floor(now / 30)}`, () => sv.reads.checks(round.id));
  const seats = seatsOf(round, me, now, checks.value, sv.cfg.timing.checkWindow);
  const inHat = activeOf(round).filter((m) => m.joinPos >= 0).length;
  // The host may start before names close, so the date is when joining ends, not when the draw begins.
  const closes = `${now > round.registerBy ? "Names closed" : "Names close"} ${dateLine(round.registerBy, { time: true })}.`;
  const lede = me === round.host ? `Your card is in. Start the draw from the host room once everyone is in. ${closes}` : `Your card is in. The draw begins when ${host} starts it. ${closes}`;

  const showCode = () => void flows.myRecoveryCode(sv.app(), round.id).then(setCode, (e: unknown) => toast(problemWords(e)));
  if (code) return <RecoveryCode {...props} code={code} onDone={() => setCode(null)} />;

  return (
    <Screen
      layout="wide"
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title={inHat === 1 ? "1 name in the hat" : `${inHat} names in the hat`}
      lede={lede}
      art={<DealtTable seats={seats} />}
      side={
        <div className={s.stack}>
          <RoundDates round={round} />
          <CalendarButton round={round} />
          <RoundRules round={round} />
          <Panel label="Every card is checked">
            <div className={s.links}>
              <p className={s.rules}>Each shuffle comes with a proof. The checking service reads every one, and so can you.</p>
              <Link to={`/r/${round.id}/check`}>Check it yourself</Link>
            </div>
          </Panel>
          <Panel label="Your recovery code">
            <div className={s.links}>
              <p className={s.rules}>If this browser forgets your card, the code opens it anywhere.</p>
              <Button kind="secondary" small onClick={showCode}>
                Show my recovery code
              </Button>
            </div>
          </Panel>
        </div>
      }
    >
      <HatNotice round={round} />
    </Screen>
  );
}
