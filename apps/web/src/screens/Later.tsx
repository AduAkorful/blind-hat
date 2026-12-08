import { navigate } from "../app/route.tsx";
import type { Route } from "../app/routes.ts";
import { Button } from "../ui/parts/Button.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import { WalletCorner } from "./WalletCorner.tsx";

const NAMES: Partial<Record<Route["name"], string>> = {
  practice: "Practice round",
  new: "Start a hat",
  check: "Check it yourself",
  me: "Your profile",
  notices: "Notices",
};

/** A screen that is drawn but not built yet. */
export function Later({ route }: { route: Route }) {
  return (
    <Screen
      corner={<WalletCorner />}
      eyebrow={NAMES[route.name] ?? "Blind Hat"}
      title="This page is on its way"
      lede="It is designed and being built. Until it is here, your hats and invitations still open from their links."
      foot={<Button onClick={() => navigate("/")}>Go to the start</Button>}
    />
  );
}
