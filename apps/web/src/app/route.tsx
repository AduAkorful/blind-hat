// A small router over the History API: one hook, one function and a link.
import { type AnchorHTMLAttributes, type MouseEvent, useSyncExternalStore } from "react";
import { type Route, parseRoute } from "./routes.ts";

const CHANGE = "bh:navigate";

let cached: { key: string; route: Route } | null = null;

function current(): Route {
  const key = location.pathname + location.hash;
  if (cached?.key !== key) cached = { key, route: parseRoute(location.pathname, location.hash) };
  return cached.route;
}

function subscribe(l: () => void): () => void {
  addEventListener("popstate", l);
  addEventListener("hashchange", l);
  addEventListener(CHANGE, l);
  return () => {
    removeEventListener("popstate", l);
    removeEventListener("hashchange", l);
    removeEventListener(CHANGE, l);
  };
}

/** The route the address bar shows. */
export function useRoute(): Route {
  return useSyncExternalStore(subscribe, current);
}

/** Moves to an address inside the app. */
export function navigate(to: string, { replace = false } = {}): void {
  if (to === location.pathname + location.search + location.hash) return;
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  dispatchEvent(new Event(CHANGE));
  scrollTo(0, 0);
}

/** Takes the invitation key out of the address bar once it is read, so it is not left in history or a screenshot. */
export function dropHash(): void {
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  dispatchEvent(new Event(CHANGE));
}

export interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
}

/** An in-app link: a real <a>, so opening it in a new tab still works. */
export function Link({ to, onClick, ...rest }: LinkProps) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={go} {...rest} />;
}
