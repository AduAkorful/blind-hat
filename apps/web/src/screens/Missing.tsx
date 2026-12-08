import { navigate } from "../app/route.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Screen } from "../ui/parts/Screen.tsx";

export function Missing({ path }: { path: string }) {
  return (
    <Screen
      eyebrow="Not found"
      title="There's no page here"
      lede={`Nothing lives at ${path}. If someone sent you this address, ask them for the link again.`}
      foot={<Button onClick={() => navigate("/")}>Go to the start</Button>}
    />
  );
}
