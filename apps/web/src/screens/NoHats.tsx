// `/` for someone with a wallet and no hats yet: the two ways into one, and what a hat is.
import { navigate } from "../app/route.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { copyText } from "./host/HostBits.tsx";
import { Example, Story } from "./Landing.tsx";
import s from "./NoHats.module.css";
import { WalletCorner } from "./WalletCorner.tsx";

export function NoHats({ address }: { address: string }) {
  return (
    <Screen
      layout="split"
      artRight
      corner={<WalletCorner />}
      eyebrow="Your hats"
      title="You're not in a hat yet"
      lede="Start one for the people you swap gifts with, or join one you've been invited to."
      art={<Example />}
      foot={
        <>
          <Button onClick={() => navigate("/new")}>Start a hat</Button>
          <Button kind="secondary" onClick={() => navigate("/practice")}>
            Try a practice round
          </Button>
        </>
      }
      below={<Story known />}
    >
      <section className={s.invited} aria-labelledby="invited">
        <h2 id="invited">Waiting for an invitation?</h2>
        <p>If the host sent you a link, open it in this browser. They can also invite your wallet, so send them its address:</p>
        <p className={s.address}>{address}</p>
        <Button kind="secondary" small onClick={() => void copyText(address, "Address copied.")}>
          Copy address
        </Button>
      </section>
    </Screen>
  );
}
