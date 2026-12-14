// `/notices`: the bell's list on a page of its own, for a link or a bookmark.
import { useWallet } from "../app/context.tsx";
import { navigate } from "../app/route.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { NoticeList } from "./NoticeList.tsx";
import { WalletCorner } from "./WalletCorner.tsx";

export default function Notices() {
  if (!useWallet().address)
    return (
      <Screen
        corner={<WalletCorner />}
        title="Connect to see your notices"
        lede="Notices are what needs you in the hats you are in."
        foot={<Button kind="secondary" onClick={() => navigate("/")}>Go to the start</Button>}
      />
    );
  return (
    <Screen corner={<WalletCorner />} title="Notices">
      <NoticeList />
    </Screen>
  );
}
