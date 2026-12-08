// The app's addresses, parsed with no React and no browser, so tests can read them.

export type Route =
  /** A stranger's landing, or "Your hats" when this browser knows a wallet. */
  | { name: "home" }
  | { name: "practice" }
  | { name: "new" }
  /** A round. `link` is the invitation key from `#k=…`; it never leaves the browser. */
  | { name: "round"; id: number; link: string | null }
  | { name: "check"; id: number }
  | { name: "me" }
  | { name: "notices" }
  /** The shared parts on one page; only `vite dev` serves it. */
  | { name: "parts" }
  | { name: "missing"; path: string };

const ID = /^[1-9][0-9]{0,14}$/;
const KEY = /^[A-Za-z0-9_-]+$/;

/** The value of `k` in a `#k=…` fragment, or null. */
export function linkFromHash(hash: string): string | null {
  const h = hash.startsWith("#") ? hash.slice(1) : hash;
  for (const part of h.split("&")) {
    const [name, value] = part.split("=", 2);
    if (name === "k" && value && KEY.test(value)) return value;
  }
  return null;
}

export function parseRoute(pathname: string, hash = ""): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const parts = path.split("/").slice(1);
  switch (path) {
    case "/":
    case "":
      return { name: "home" };
    case "/practice":
      return { name: "practice" };
    case "/new":
      return { name: "new" };
    case "/me":
      return { name: "me" };
    case "/notices":
      return { name: "notices" };
    case "/parts":
      return { name: "parts" };
  }
  if (parts[0] === "r" && parts[1] && ID.test(parts[1])) {
    const id = Number(parts[1]);
    if (parts.length === 2) return { name: "round", id, link: linkFromHash(hash) };
    if (parts.length === 3 && parts[2] === "check") return { name: "check", id };
  }
  return { name: "missing", path };
}

/** The address of a route, for links. The invitation key is left out: it is only ever read, never written. */
export function pathOf(r: Route): string {
  switch (r.name) {
    case "home":
      return "/";
    case "round":
      return `/r/${r.id}`;
    case "check":
      return `/r/${r.id}/check`;
    case "missing":
      return r.path;
    default:
      return `/${r.name}`;
  }
}
