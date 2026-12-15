import { type ComponentType, Suspense, lazy, useEffect, useRef } from "react";
import { useRoute } from "./app/route.tsx";
import type { Route } from "./app/routes.ts";
import { Toasts } from "./ui/parts/Toast.tsx";
import { CrashGuard } from "./screens/Crash.tsx";
import { Hats } from "./screens/Hats.tsx";
import { Landing } from "./screens/Landing.tsx";
import { Missing } from "./screens/Missing.tsx";
import { RoundScreen } from "./screens/round/RoundScreen.tsx";
import { HostScreen } from "./screens/host/HostRoom.tsx";
import { KeepsakeScreen } from "./screens/round/Keepsake.tsx";
import { NewHat } from "./screens/host/NewHat.tsx";

// Both are left out of production builds: `import.meta.env.DEV` is false there,
// so the bundler drops the branch and never emits the chunks.
const Parts: ComponentType | null = import.meta.env.DEV ? lazy(() => import("./screens/Parts.tsx")) : null;
// Pages most visits never open load when they are asked for.
const CheckScreen = lazy(() => import("./screens/round/Check.tsx").then((m) => ({ default: m.CheckScreen })));
const Profile = lazy(() => import("./screens/Profile.tsx"));
const GroupScreen = lazy(() => import("./screens/round/Group.tsx").then((m) => ({ default: m.GroupScreen })));
const Notices = lazy(() => import("./screens/Notices.tsx"));
const How = lazy(() => import("./screens/How.tsx").then((m) => ({ default: m.How })));
const PracticeScreen = lazy(() => import("./screens/practice/Practice.tsx").then((m) => ({ default: m.PracticeScreen })));
const TestKeys: ComponentType | null =
  import.meta.env.DEV && import.meta.env.VITE_TEST_KEYS === "1" ? lazy(() => import("./app/TestKeys.tsx")) : null;

const TITLES: Record<Route["name"], string> = {
  home: "Blind Hat",
  hats: "Your hats · Blind Hat",
  practice: "Practice round · Blind Hat",
  how: "How it works · Blind Hat",
  new: "Start a hat · Blind Hat",
  round: "Your hat · Blind Hat",
  check: "Check it yourself · Blind Hat",
  host: "Host room · Blind Hat",
  ornament: "Your keepsake · Blind Hat",
  group: "The same people · Blind Hat",
  me: "Your profile · Blind Hat",
  notices: "Notices · Blind Hat",
  parts: "Parts · Blind Hat",
  missing: "Not found · Blind Hat",
};

function screenFor(r: Route) {
  switch (r.name) {
    case "home":
      return <Landing />;
    case "hats":
      return <Hats />;
    case "round":
      return <RoundScreen id={r.id} link={r.link} />;
    case "check":
      return <CheckScreen key={r.id} id={r.id} />;
    case "how":
      return <How occasion={r.occasion} from={r.from} link={r.link} />;
    case "host":
      return <HostScreen id={r.id} />;
    case "ornament":
      return <KeepsakeScreen id={r.id} />;
    case "group":
      return <GroupScreen id={r.id} />;
    case "me":
      return <Profile />;
    case "notices":
      return <Notices />;
    case "new":
      return <NewHat key={r.from ?? 0} from={r.from} />;
    case "practice":
      return <PracticeScreen key={`${r.occasion}/${r.from}`} occasion={r.occasion} from={r.from} link={r.link} />;
    case "parts":
      return Parts ? <Parts /> : <Missing path="/parts" />;
    case "missing":
      return <Missing path={r.path} />;
  }
}

export function App() {
  const route = useRoute();
  const first = useRef(true);
  const key = route.name === "round" || route.name === "check" || route.name === "host" || route.name === "ornament" || route.name === "group" ? `${route.name}/${route.id}` : route.name;

  useEffect(() => {
    document.title = TITLES[route.name];
    // After moving inside the app, start a screen reader at the new screen, not the old focus.
    if (first.current) first.current = false;
    else document.getElementById("main")?.focus({ preventScroll: true });
  }, [key, route.name]);

  return (
    <>
      <a className="skip" href="#main">
        Skip to the page
      </a>
      <CrashGuard at={route}>
        <Suspense fallback={null}>{screenFor(route)}</Suspense>
      </CrashGuard>
      <Toasts />
      {TestKeys ? (
        <Suspense fallback={null}>
          <TestKeys />
        </Suspense>
      ) : null}
    </>
  );
}
