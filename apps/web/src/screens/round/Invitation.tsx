import { LIMITS, flows } from "@blind-hat/client";
import type { LinkKey } from "@blind-hat/crypto";
import { useEffect, useState } from "react";
import { useRead, useServices, useWallet } from "../../app/context.tsx";
import { dropHash, navigate } from "../../app/route.tsx";
import { howPath, linkFromHash, practicePath } from "../../app/routes.ts";
import { activeOf } from "../../app/stage.ts";
import { ArchFrame } from "../../ui/parts/ArchFrame.tsx";
import { Button } from "../../ui/parts/Button.tsx";
import { Field } from "../../ui/parts/Field.tsx";
import { Notice, Small } from "../../ui/parts/Panel.tsx";
import { Screen } from "../../ui/parts/Screen.tsx";
import { Seal } from "../../ui/parts/Seal.tsx";
import { toast } from "../../ui/parts/Toast.tsx";
import { problemWords } from "../../ui/words.ts";
import { RoundCorner, RoundDates, RoundRules, eyebrowOf, useHost } from "./RoundBits.tsx";
import s from "./round.module.css";
import type { RoundProps } from "./shared.ts";

const enc = new TextEncoder();

/** A newcomer: whose round, its dates and rules, and the way in. */
export function Invitation({ round, onJoin, byLink }: RoundProps & { onJoin: () => void; byLink?: boolean }) {
  const { host, Host } = useHost(round);
  const w = useWallet();
  const approved = round.invited.some((i) => i.addr === w.address && i.via === "link");
  const inHat = activeOf(round).filter((m) => m.joinPos >= 0).length;
  // A host who put themselves in joins like anyone else; the draw keeps their person from them too.
  const linkKey = byLink ? linkFromHash(location.hash) : null;
  const hosting = w.address === round.host;
  return (
    <Screen
      layout="split"
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title={hosting ? "Your own card" : byLink ? `${Host} sent you a link` : approved ? `${Host} let you in` : `${Host} invited you`}
      lede={hosting ? "You host this hat and play in it. Hosting shows you who is in, never who gives to whom: you will only see the one person you give to." : `A draw nobody can peek at, not even ${host}. You will only ever see the one person you give to.`}
      art={
        <ArchFrame closed className={s.card}>
          <Seal size={96} label="A sealed card" />
          <p className={s.cardLine}>{inHat === 1 ? "1 name in the hat" : `${inHat} names in the hat`}</p>
        </ArchFrame>
      }
      artFirst
      foot={
        <>
          <Button onClick={onJoin}>{byLink ? "Ask to join" : hosting ? "Put my card in" : "Join the draw"}</Button>
          <Button kind="secondary" onClick={() => navigate(practicePath(round.occasion, round.id, linkKey))}>
            Try a practice round first
          </Button>
          <Button kind="link" onClick={() => navigate(howPath(round.occasion, round.id, linkKey))}>
            How nobody can peek
          </Button>
          {byLink ? <Small>{Host} approves each person who joins by link.</Small> : null}
        </>
      }
      side={
        <div className={s.stack}>
          <RoundDates round={round} />
          <RoundRules round={round} />
        </div>
      }
    />
  );
}

/** A link joiner with a wallet: the name the host will see, then the request. */
export function AskToJoin({ round, refresh, linkKey }: RoundProps & { linkKey: LinkKey }) {
  const sv = useServices();
  const w = useWallet();
  const { Host } = useHost(round);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profile = useRead(w.address ? `wallet:${w.address}` : null, () => sv.reads.wallet(w.address!));
  useEffect(() => {
    if (profile.value?.nickname) setName((n) => n || profile.value!.nickname);
  }, [profile.value]);

  const over = enc.encode(name).length > LIMITS.name;
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await flows.requestToJoin(sv.app(), round.id, linkKey, name.trim());
      dropHash();
      toast(res.relayed ? "Request sent. The round paid its fee for you." : "Request sent.");
      refresh();
    } catch (e) {
      setError(problemWords(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title="Ask to join"
      lede={`${Host} approves each person who joins by link. Give the name they know you by.`}
      foot={
        <Button onClick={() => void send()} disabled={!name.trim() || over} busy={busy ? "Sending…" : undefined}>
          Send my request
        </Button>
      }
    >
      <div className={s.stack}>
        {error ? <Notice title="Not sent">{error}</Notice> : null}
        <Field label="Your name" value={name} onChange={setName} maxBytes={LIMITS.name} isPublic="The host and the group see this" autoComplete="nickname" />
        <Small>If your wallet holds no GNOT, the round pays the small fee to send this.</Small>
      </div>
    </Screen>
  );
}

/** Asked; the host has not answered yet. */
export function Requested({ round }: RoundProps) {
  const { host, Host } = useHost(round);
  return (
    <Screen
      corner={<RoundCorner round={round} />}
      eyebrow={eyebrowOf(round)}
      title="Request sent"
      lede={`${Host} will see your name. Once they approve you, come back to this page to shuffle your card in.`}
      art={
        <ArchFrame closed className={s.card}>
          <Seal size={88} label="A sealed card" />
          <p className={s.cardLine}>Waiting for {host}</p>
        </ArchFrame>
      }
      artFirst
      foot={
        <Button kind="secondary" onClick={() => navigate("/")}>
          Go to your hats
        </Button>
      }
    >
      <RoundDates round={round} only={["registerBy"]} />
    </Screen>
  );
}
