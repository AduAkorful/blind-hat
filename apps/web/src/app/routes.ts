// The app's addresses, parsed with no React and no browser, so tests can read them.

export type Route =
  /** The landing page, for everyone. */
  | { name: "home" }
  /** Every hat the wallet is in. */
  | { name: "hats" }
  /**
   * The practice round. `occasion` picks its words and ornament; `from` is the
   * round whose invitation led here, with its link key, so the end can lead back.
   */
  | { name: "practice"; occasion: string | null; from: number | null; link: string | null }
  /** How it works. It carries the same invitation as the practice round, to lead back to it. */
  | { name: "how"; occasion: string | null; from: number | null; link: string | null }
  /** Start a hat; `from` is a finished round to run again with the same people. */
  | { name: "new"; from: number | null }
  /** A round. `link` is the invitation key from `#k=…`; it never leaves the browser. */
  | { name: "round"; id: number; link: string | null }
  | { name: "check"; id: number }
  /** The connected wallet's ornament from a round. */
  | { name: "ornament"; id: number }
  /** The rounds played by the same people as this one, and a way to run it again. */
  | { name: "group"; id: number }
  /** The host room of a round. */
  | { name: "host"; id: number }
  | { name: "me" }
  | { name: "notices" }
  /** The shared parts on one page; only `vite dev` serves it. */
  | { name: "parts" }
  | { name: "missing"; path: string };

const ID = /^[1-9][0-9]{0,14}$/;
const KEY = /^[A-Za-z0-9_-]+$/;

function fromHash(hash: string, key: string): string | null {
  const h = hash.startsWith("#") ? hash.slice(1) : hash;
  for (const part of h.split("&")) {
    const [name, value] = part.split("=", 2);
    if (name === key && value) return value;
  }
  return null;
}

/** The value of `k` in a `#k=…` fragment, or null. */
export function linkFromHash(hash: string): string | null {
  const v = fromHash(hash, "k");
  return v && KEY.test(v) ? v : null;
}

const OCCASION = /^[a-z0-9-]{1,24}$/;

/** The occasion and the invitation a page was opened from. */
interface Origin {
  occasion: string | null;
  from: number | null;
  link: string | null;
}

/** `#occasion=…&from=<id>&k=…`, on the practice round's address and How it works. */
function originFromHash(hash: string): Origin {
  const occasion = fromHash(hash, "occasion");
  const from = fromHash(hash, "from");
  const id = from && ID.test(from) ? Number(from) : null;
  return { occasion: occasion && OCCASION.test(occasion) ? occasion : null, from: id, link: id ? linkFromHash(hash) : null };
}

function originHash(occasion: string | null, from?: number | null, link?: string | null): string {
  const parts = [...(occasion ? [`occasion=${occasion}`] : []), ...(from ? [`from=${from}`] : []), ...(from && link ? [`k=${link}`] : [])];
  return parts.length ? `#${parts.join("&")}` : "";
}

/** The practice round's address, from an invitation or with an occasion chosen. */
export const practicePath = (occasion: string | null, from?: number | null, link?: string | null): string => `/practice${originHash(occasion, from, link)}`;

/** How it works, from an invitation. */
export const howPath = (occasion: string | null, from?: number | null, link?: string | null): string => `/how${originHash(occasion, from, link)}`;

/** The round in `#again=<id>`, to run again; null when there is none. */
export function againFromHash(hash: string): number | null {
  const v = fromHash(hash, "again");
  return v && ID.test(v) ? Number(v) : null;
}

export function parseRoute(pathname: string, hash = ""): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const parts = path.split("/").slice(1);
  switch (path) {
    case "/":
    case "":
      return { name: "home" };
    case "/practice":
      return { name: "practice", ...originFromHash(hash) };
    case "/how":
      return { name: "how", ...originFromHash(hash) };
    case "/new":
      return { name: "new", from: againFromHash(hash) };
    case "/hats":
      return { name: "hats" };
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
    if (parts.length === 3 && parts[2] === "host") return { name: "host", id };
    if (parts.length === 3 && parts[2] === "ornament") return { name: "ornament", id };
    if (parts.length === 3 && parts[2] === "group") return { name: "group", id };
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
    case "host":
      return `/r/${r.id}/host`;
    case "ornament":
      return `/r/${r.id}/ornament`;
    case "group":
      return `/r/${r.id}/group`;
    case "new":
      return r.from ? `/new#again=${r.from}` : "/new";
    case "missing":
      return r.path;
    default:
      return `/${r.name}`;
  }
}
