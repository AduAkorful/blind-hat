import { useWallet } from "../app/context.tsx";
import { YourHats } from "./Hats.tsx";
import { Landing } from "./Landing.tsx";

/** `/`: a stranger's landing, or "Your hats" once this browser knows a wallet. */
export function Home() {
  const w = useWallet();
  return w.address ? <YourHats address={w.address} /> : <Landing />;
}
