import { useRead, useServices, useWallet } from "../../app/context.tsx";
import { Link } from "../../app/route.tsx";
import { activeOf, seatsOf } from "../../app/stage.ts";
import { dateLine } from "../../ui/parts/DateLine.tsx";
import { DealtTable } from "../../ui/parts/DealtTable.tsx";
import { Panel } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { CalendarButton, HatNotice, RoundCorner, RoundDates, RoundRules, eyebrowOf, useHost } from "./RoundBits.tsx";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

/**
 * The waiting room: the hat as place cards, each sealed once checked.
 */
export function Waiting({ round, now }: RoundProps) {
  const sv = useServices();
  const { host } = useHost(round);
  const me = useWallet().address;
  // Read the checks again every half minute while the page is open.
  const checks = useRead(`checks:${round.id}:${round.step}:${Math.floor(now / 30)}`, () => sv.reads.checks(round.id));
  const seats = seatsOf(round, me, now, checks.value, sv.cfg.timing.checkWindow);
  const inHat = activeOf(round).filter((m) => m.joinPos >= 0).length;
  // The host may start before names close, so the date is when joining ends, not when the draw begins.
  const closes = `${now > round.registerBy ? "Names closed" : "Names close"} ${dateLine(round.registerBy, { time: true })}.`;
  const lede = me === round.host ? `Your card is in. Start the draw from the host room once everyone is in. ${closes}` : `Your card is in. The draw begins when ${host} starts it. ${closes}`;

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
        </div>
      }
    >
      <HatNotice round={round} />
    </Screen>
  );
}
