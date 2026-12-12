// What shows when a screen breaks while drawing, in place of a blank page.
// CrashGuard wraps the screens and keeps the app's look. LastGuard wraps
// everything, so it leans on nothing that could itself be what broke.
import { Component, type ErrorInfo, type ReactNode } from "react";
import { navigate } from "../app/route.tsx";
import { Button } from "../ui/parts/Button.tsx";
import { Screen } from "../ui/parts/Screen.tsx";
import s from "./Crash.module.css";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)) || "No message";

interface GuardState {
  /** Boxed, because anything can be thrown, null included. */
  broke: { error: unknown } | null;
  at: unknown;
}

/** Shows the crash screen for a screen that broke. Going to another address (`at`) tries again. */
export class CrashGuard extends Component<{ at: unknown; children: ReactNode }, GuardState> {
  override state: GuardState = { broke: null, at: this.props.at };

  static getDerivedStateFromError(error: unknown): Partial<GuardState> {
    return { broke: { error } };
  }

  static getDerivedStateFromProps(props: { at: unknown }, state: GuardState): Partial<GuardState> | null {
    return props.at === state.at ? null : { broke: null, at: props.at };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("A screen broke while drawing.", error, info.componentStack);
  }

  override render() {
    return this.state.broke ? <Crash error={this.state.broke.error} /> : this.props.children;
  }
}

function Crash({ error }: { error: unknown }) {
  const home = location.pathname === "/";
  return (
    <Screen
      eyebrow="Something broke"
      title="This page stopped working"
      lede="Reload it to carry on. What your wallet already sent is on the chain, and what this browser saved is still here."
      foot={
        <>
          <Button onClick={() => location.reload()}>Reload the page</Button>
          {home ? null : (
            <Button kind="secondary" onClick={() => navigate("/")}>
              Go to the start
            </Button>
          )}
        </>
      }
    >
      <details className={s.details}>
        <summary>What went wrong</summary>
        <p className={s.message}>{messageOf(error)}</p>
      </details>
    </Screen>
  );
}

/** The last resort, when the app's own frame broke: plain words and a plain button. */
export class LastGuard extends Component<{ children: ReactNode }, { broke: { error: unknown } | null }> {
  override state: { broke: { error: unknown } | null } = { broke: null };

  static getDerivedStateFromError(error: unknown) {
    return { broke: { error } };
  }

  override render() {
    if (!this.state.broke) return this.props.children;
    return (
      <main className="boot-error">
        <h1>Blind Hat stopped working</h1>
        <p>Reload the page to carry on. What went wrong: {messageOf(this.state.broke.error)}</p>
        <button type="button" onClick={() => location.reload()}>
          Reload the page
        </button>
      </main>
    );
  }
}
