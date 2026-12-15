import { type ReactNode, useEffect, useRef } from "react";
import { useWallet } from "../../app/context.tsx";
import { Link, useRoute } from "../../app/route.tsx";
import { Mark } from "./Mark.tsx";
import s from "./Screen.module.css";

/**
 * How a screen spreads out on a desktop. On a phone every layout is one column.
 * - center: one card in the middle, for private moments (your person, your code);
 * - split: the picture on the left, the words and steps on the right;
 * - wide: the main column with a side column of details.
 */
export type Layout = "center" | "split" | "wide";

export interface ScreenProps {
  layout?: Layout;
  eyebrow?: ReactNode;
  title?: ReactNode;
  lede?: ReactNode;
  /** The picture, card or slips the screen is about. */
  art?: ReactNode;
  /** On a phone, show the art above the title instead of below the lede. */
  artFirst?: boolean;
  /** The steps forward, at the foot on a phone. */
  foot?: ReactNode;
  /** Details beside the main column on a desktop; below it on a phone. */
  side?: ReactNode;
  /** Put the art on the right of a split layout, so the words are read first. */
  artRight?: boolean;
  /** A full-width story under the first screenful. */
  below?: ReactNode;
  /** The top bar's right side, such as the wallet. */
  corner?: ReactNode;
  children?: ReactNode;
}

/** The top bar's pages: your hats once this browser knows a wallet, and how it works for everyone. */
function BarLinks() {
  const route = useRoute().name;
  const known = !!useWallet().address;
  return (
    <span className={s.links}>
      {known ? (
        <Link to="/hats" className={s.hats} aria-current={route === "hats" ? "page" : undefined}>
          Your hats
        </Link>
      ) : null}
      <Link to="/how" className={`${s.hats} ${s.how}`} aria-current={route === "how" ? "page" : undefined}>
        How it works
      </Link>
    </span>
  );
}

/** Set once the first screen has shown, so a page load keeps the browser's own focus. */
let shown = false;

export function Screen({ layout = "center", eyebrow, title, lede, art, artFirst, foot, side, artRight, below, corner, children }: ScreenProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // A new screen replaces the button that led to it, which drops focus to the page. Put it on
  // the new heading instead, so a screen reader reads where the person is and Tab carries on from there.
  useEffect(() => {
    if (shown && (document.activeElement === document.body || document.activeElement === null)) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
    shown = true;
  }, [title]);
  const head =
    eyebrow || title || lede ? (
      <header className={s.head}>
        {eyebrow ? <p className={s.eyebrow}>{eyebrow}</p> : null}
        {title ? (
          <h1 className={s.title} ref={heading} tabIndex={-1}>
            {title}
          </h1>
        ) : null}
        {lede ? <p className={s.lede}>{lede}</p> : null}
      </header>
    ) : null;
  return (
    <div className={s.screen}>
      <nav className={s.bar} aria-label="Blind Hat">
        <Link to="/" className={s.brand}>
          <Mark />
          <span className={s.name}>Blind Hat</span>
        </Link>
        <BarLinks />
        {corner ? <div className={s.corner}>{corner}</div> : null}
      </nav>
      <main className={[s.page, s[layout], artFirst ? s.artFirst : "", artRight ? s.artRight : ""].join(" ")} id="main" tabIndex={-1}>
        {art && !artRight ? <div className={s.art}>{art}</div> : null}
        <div className={s.main}>
          {head}
          {children ? <div className={s.body}>{children}</div> : null}
          {foot ? <div className={s.foot}>{foot}</div> : null}
        </div>
        {/* Art on the right also comes after the words for a screen reader and the Tab key. */}
        {art && artRight ? <div className={s.art}>{art}</div> : null}
        {side ? <aside className={s.side}>{side}</aside> : null}
        {below ? <div className={s.below}>{below}</div> : null}
      </main>
    </div>
  );
}
