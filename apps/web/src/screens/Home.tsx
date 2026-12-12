import { useWallet } from "../app/context.tsx";
import { navigate } from "../app/route.tsx";
import { ArchFrame } from "../ui/parts/ArchFrame.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { Seal } from "../ui/parts/Seal.tsx";
import { YourHats } from "./Hats.tsx";
import s from "./Home.module.css";
import { WalletCorner } from "./WalletCorner.tsx";

/** `/`: a stranger's landing, or "Your hats" once this browser knows a wallet. */
export function Home() {
  const w = useWallet();
  return w.address ? <YourHats address={w.address} /> : <Landing />;
}

function Landing() {
  return (
    <Screen
      layout="split"
      corner={<WalletCorner />}
      eyebrow="Gift draws"
      title={
        <>
          Draw names. <em>Nobody</em> can peek.
        </>
      }
      lede="Everyone shuffles a sealed card into the hat. Each person learns only who they give to. Not even the host can see the rest."
      art={
        <ArchFrame closed className={s.hero}>
          <Seal size={112} label="The Blind Hat seal" />
          <p className={s.heroLine}>Your person stays sealed until you break it.</p>
        </ArchFrame>
      }
      artFirst
      foot={
        <>
          <Button onClick={() => navigate("/practice")}>Try a practice round</Button>
          <Button kind="secondary" onClick={() => navigate("/new")}>
            Start a hat
          </Button>
          <Button kind="link" onClick={() => navigate("/how")}>
            How nobody can peek
          </Button>
          <p className={s.small}>The practice round needs no wallet and nothing is sent.</p>
        </>
      }
    />
  );
}
