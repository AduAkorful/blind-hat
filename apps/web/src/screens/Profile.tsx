// `/me`: your tree of ornaments, your awards, what you write about yourself, and what this browser may sign.
import { awardPicture, awardShareText, claimable, flows, gnot, keepsakePicture, treeOf, treeShareText } from "@blind-hat/client";
import { useEffect, useState } from "react";
import { useRead, useServices, useWallet } from "../app/context.tsx";
import { sharePicture, sharePng, treePng } from "../platform/share.ts";
import { navigate } from "../app/route.tsx";
import { shortAddress } from "../app/stage.ts";
import { Paper } from "../ui/parts/Paper.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Field } from "../ui/parts/Field.tsx";
import { Ornament } from "../ui/parts/Ornament.tsx";
import { Notice, Panel, Small } from "../ui/parts/Panel.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { toast } from "../ui/parts/Toast.tsx";
import { problemWords } from "../ui/words.ts";
import { useAct, copyText } from "./host/HostBits.tsx";
import { Hanging } from "./Hanging.tsx";
import s from "./Profile.module.css";
import { WalletCorner } from "./WalletCorner.tsx";

const NICKNAME_MAX = 40;
const WISHLIST_MAX = 1000;
/** The longest a wish can be when joining; a longer standing wishlist is not copied into it. */
const WISH_MAX = 280;
const bytes = (v: string): number => new TextEncoder().encode(v).length;

export default function Profile() {
  const w = useWallet();
  const address = w.address;

  if (!address)
    return (
      <Screen
        corner={<WalletCorner />}
        eyebrow="Profile"
        title="Connect to see your profile"
        lede="Your keepsakes, awards and wishlist belong to the wallet you play with."
        foot={<Button kind="secondary" onClick={() => navigate("/")}>Go to the start</Button>}
      />
    );
  return <Signed address={address} ready={w.status === "ready"} />;
}

function Signed({ address, ready }: { address: string; ready: boolean }) {
  const sv = useServices();
  const wallet = useRead(`wallet:${address}`, () => sv.reads.wallet(address));
  const rounds = useRead(`profile-rounds:${address}`, () => sv.reads.walletRoundViews(address));
  const designs = useRead("designs", () => sv.reads.designs());
  const save = useAct();
  const claim = useAct();

  const [nickname, setNickname] = useState("");
  const [wishlist, setWishlist] = useState("");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (wallet.value && !loaded) {
      setNickname(wallet.value.nickname);
      setWishlist(wallet.value.wishlist);
      setLoaded(true);
    }
  }, [wallet.value, loaded]);

  const views = rounds.value?.rounds ?? [];
  const tree = treeOf(address, views);
  const kept = wallet.value?.facts.kept ?? 0;
  const missing = Math.max(0, kept - tree.length);
  const ready2claim = wallet.value ? claimable(address, views, wallet.value) : [];
  const labelOf = (key: string): string => designs.value?.awards.find((a) => a.key === key)?.label ?? key;
  const facts = wallet.value?.facts ?? {};
  const line = [
    `${facts.kept ?? 0} ${facts.kept === 1 ? "keepsake" : "keepsakes"}`,
    `${facts.hosted ?? 0} hosted`,
    `${facts.detective ?? 0} right ${facts.detective === 1 ? "guess" : "guesses"}`,
  ].join(" · ");

  const dirty = loaded && wallet.value ? nickname !== wallet.value.nickname || wishlist !== wallet.value.wishlist : false;
  const tooLong = bytes(nickname) > NICKNAME_MAX || bytes(wishlist) > WISHLIST_MAX;
  const saveProfile = () =>
    void save.run(
      "Saving…",
      async () => {
        await flows.setProfile(sv.app(), nickname.trim(), wishlist.trim());
        wallet.again();
        setLoaded(false);
      },
      "Saved to your profile.",
    );
  const claimAward = (key: string, round: number) =>
    void claim.run(
      "Claiming…",
      async () => {
        await flows.claimAward(sv.app(), key, round);
        wallet.again();
      },
      `${labelOf(key)} claimed.`,
    );

  const [sharing, setSharing] = useState(false);
  // The picture carries the nickname you chose, never an address, and no round or person.
  const shareTree = async () => {
    setSharing(true);
    try {
      const pics = await Promise.all(tree.slice(-12).map((t) => keepsakePicture(sv.rpc, sv.cfg.realm, t.token)));
      const png = await treePng(
        pics.map((p) => p.svg),
        wallet.value?.nickname ?? "",
      );
      const out = await sharePng(png, "my blind hat keepsakes.png", treeShareText(tree.length, location.origin));
      if (out === "saved") toast("Saved a picture of your keepsakes.");
    } catch (e) {
      toast(problemWords(e));
    } finally {
      setSharing(false);
    }
  };

  // Years from the first ornament to the latest, so a year missed shows as a gap.
  const years = tree.length ? Array.from({ length: tree[tree.length - 1]!.year - tree[0]!.year + 1 }, (_, i) => tree[0]!.year + i).reverse() : [];

  return (
    <Screen
      layout="wide"
      corner={<WalletCorner />}
      eyebrow="Profile"
      title={wallet.value?.nickname || shortAddress(address)}
      lede={wallet.value ? line : undefined}
      side={
        <>
          <SigningPanel address={address} ready={ready} />
          <Panel label="Wallet">
            <p className={s.address}>{address}</p>
            <div className={s.row}>
              <Button kind="secondary" small onClick={() => void copyText(address, "Address copied.")}>
                Copy address
              </Button>
              <Button
                kind="secondary"
                small
                onClick={() => {
                  void sv.forgetWallet().then(() => navigate("/"));
                }}
              >
                Forget this wallet here
              </Button>
            </div>
            <Small>Your round secrets stay in this browser. Turn signing off first if you want it gone from Adena too.</Small>
          </Panel>
        </>
      }
    >
      {wallet.error ? (
        <Notice title="Couldn't read your record">
          {problemWords(wallet.error)}{" "}
          <button type="button" className={s.linkButton} onClick={wallet.again}>
            Try again
          </button>
        </Notice>
      ) : null}

      <section className={s.section} aria-labelledby="tree">
        <h2 id="tree" className={s.h2}>
          Your keepsakes
        </h2>
        {rounds.loading && !rounds.value ? <Small>Reading your hats…</Small> : null}
        {tree.length === 0 && rounds.value ? <p className={s.empty}>Your first keepsake shows here once you finish a round.</p> : null}
        {tree.length ? (
          <Paper className={s.tree}>
            {years.map((y) => {
              const row = tree.filter((t) => t.year === y);
              return (
                <div key={y} className={s.year}>
                  <span className={s.yearLabel}>{y}</span>
                  {row.length ? (
                    <div className={s.hung}>
                      {row.map((t) => (
                        <Hanging key={t.token} round={t.round} token={t.token} name={t.name} />
                      ))}
                    </div>
                  ) : (
                    <span className={s.gap}>Nothing from this year</span>
                  )}
                </div>
              );
            })}
          </Paper>
        ) : null}
        {missing > 0 && rounds.value ? (
          <Small>
            {missing === 1 ? "1 of your keepsakes is" : `${missing} of your ${kept} keepsakes are`} from {missing === 1 ? "a hat" : "hats"} this browser hasn't opened. Open the round's page to bring {missing === 1 ? "it" : "them"} here.
          </Small>
        ) : null}
        {rounds.value?.failed ? <Small>Some hats couldn't be read just now.</Small> : null}
        {tree.length ? (
          <div className={s.row}>
            <Button kind="secondary" small busy={sharing ? "Getting the picture ready…" : undefined} onClick={() => void shareTree()}>
              Share my keepsakes
            </Button>
          </div>
        ) : null}
      </section>

      <section className={s.section} aria-labelledby="awards">
        <h2 id="awards" className={s.h2}>
          Awards
        </h2>
        {claim.problem ? <Notice title="Not claimed">{claim.problem}</Notice> : null}
        <div className={s.medals}>
          {(wallet.value?.awards ?? []).map((a) => (
            <Medal key={a.key} token={a.token} label={a.label || labelOf(a.key)} />
          ))}
          {ready2claim.map((c) => (
            <div key={c.key} className={`${s.medal} ${s.ready}`}>
              <span className={s.medalName}>{labelOf(c.key)}</span>
              <span className={s.medalNote}>Ready to claim</span>
              <Button small onClick={() => claimAward(c.key, c.round)} disabled={!ready || claim.busy !== null} busy={claim.busy ?? undefined}>
                Claim
              </Button>
            </div>
          ))}
        </div>
        {wallet.value && wallet.value.awards.length === 0 && ready2claim.length === 0 ? <p className={s.empty}>Awards come from playing: finishing a round, guessing who had you, hosting.</p> : null}
        {ready2claim.length && !ready ? <Small>Connect your wallet to claim.</Small> : null}
      </section>

      <section className={s.section} aria-labelledby="about">
        <h2 id="about" className={s.h2}>
          About you
        </h2>
        <Field label="Nickname" value={nickname} onChange={setNickname} maxBytes={NICKNAME_MAX} isPublic="Public, and printed on keepsakes made from now on" disabled={!loaded} />
        <Field
          label="Your standing wishlist"
          value={wishlist}
          onChange={setWishlist}
          rows={3}
          maxBytes={WISHLIST_MAX}
          isPublic="Public"
          hint={bytes(wishlist) > WISH_MAX ? "Fills your wish in each new round, but only when it is short enough to fit a wish." : "Fills your wish in each new round."}
          disabled={!loaded}
        />
        {save.problem ? <Notice title="Not saved">{save.problem}</Notice> : null}
        <div className={s.row}>
          <Button onClick={saveProfile} disabled={!ready || !dirty || tooLong || save.busy !== null} busy={save.busy ?? undefined}>
            Save
          </Button>
        </div>
        {!ready ? <Small>Connect your wallet to save.</Small> : null}
      </section>
    </Screen>
  );
}

function Medal({ token, label }: { token: string; label: string }) {
  const sv = useServices();
  const pic = useRead(`award:${token}`, () => awardPicture(sv.rpc, sv.cfg.realm, token));
  return (
    <div className={s.medal}>
      {pic.value ? <Ornament svg={pic.value.svg} alt={`${label} medal`} size={72} /> : <span className={s.medalBlank} aria-hidden />}
      <span className={s.medalName}>{label}</span>
      {pic.value ? (
        <button
          type="button"
          className={s.linkButton}
          onClick={() =>
            void sharePicture(pic.value!.svg, `${label} award.png`, awardShareText(label, location.origin)).then(
              (out) => out === "saved" && toast("Saved a picture of your award."),
              (e: unknown) => toast(problemWords(e)),
            )
          }
        >
          Share
        </button>
      ) : null}
    </div>
  );
}

function SigningPanel({ address, ready }: { address: string; ready: boolean }) {
  const sv = useServices();
  const state = useRead(`signing:${address}:${ready}`, () => sv.signing());
  const cap = useRead("signing-cap", () => sv.signingCap());
  const act = useAct();
  const v = state.value;
  if (!v || v.state === "unavailable") return null;
  const turnOn = () =>
    void act.run("Waiting for Adena…", async () => {
      if ((await sv.allowSigning()) === "unsupported") toast("This version of Adena can't do that, so it will ask you at each step.");
      state.again();
    });
  const turnOff = () =>
    void act.run(
      "Waiting for Adena…",
      async () => {
        await sv.stopSigning();
        state.again();
      },
      "This browser can't sign any more.",
    );
  const on = v.state === "on";
  return (
    <Panel label="This browser can sign">
      <p className={s.signing}>
        {on
          ? `On. Blind Hat steps only, up to ${gnot(cap.value ?? v.left)} a day. Left today: ${gnot(v.left)}.`
          : v.state === "off"
            ? "Off. Each step asks Adena."
            : v.state === "unknown"
              ? "The chain couldn't be reached to check."
              : v.line}
      </p>
      {act.problem ? <Notice title="Nothing changed">{act.problem}</Notice> : null}
      <div className={s.row}>
        {on ? (
          <Button kind="secondary" small onClick={turnOff} disabled={!ready || act.busy !== null} busy={act.busy ?? undefined}>
            Turn off
          </Button>
        ) : (
          <Button small onClick={turnOn} disabled={!ready || act.busy !== null} busy={act.busy ?? undefined}>
            {v.state === "off" ? "Turn on" : "Set up again"}
          </Button>
        )}
      </div>
      {!ready ? <Small>Connect Adena to change this.</Small> : null}
    </Panel>
  );
}
