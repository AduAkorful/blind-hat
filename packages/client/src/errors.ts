// Errors the app shows. The realm's panics are already plain sentences, so a
// refusal is shown in the realm's own words.

export type ProblemKind =
  /** The app refused before asking for a signature: the realm would refuse too. */
  | "precheck"
  /** The chain or the realm refused the transaction. */
  | "refused"
  /** The person declined in their wallet. */
  | "rejected"
  /** The wallet is missing, locked, on another network or cannot do this. */
  | "wallet"
  /** The node or the service could not be reached. */
  | "network"
  /** This browser does not hold what the step needs, such as the round's secrets. */
  | "missing";

export class Problem extends Error {
  readonly kind: ProblemKind;
  constructor(kind: ProblemKind, message: string) {
    super(message);
    this.kind = kind;
    this.name = "Problem";
  }
}

/** The wallet sent a transaction that no block holds yet. It may still land, so its hash is kept to look for it. */
export class Unconfirmed extends Problem {
  readonly hash: string;
  constructor(hash: string) {
    super("network", "The transaction was sent but has not shown in a block yet. Check again in a moment.");
    this.hash = hash;
  }
}

/** The sentence a realm panicked with, from a chain log or wallet message. */
export function realmSentence(log: string): string {
  const marker = "panic: ";
  const at = log.lastIndexOf(marker);
  const rest = at >= 0 ? log.slice(at + marker.length) : log;
  const line = (rest.trim().split("\n", 1)[0] ?? "").trim();
  return line || "The transaction failed.";
}

/** Plain words for the chain's own refusals of a session-signed or funded call. */
export function chainSentence(log: string): string {
  if (/unknown session/i.test(log)) return "This browser's signing key is not registered for this wallet.";
  if (/session expired|SessionExpired/i.test(log)) return "This browser's signing key has expired.";
  if (/not permitted by session|SessionNotAllowed/i.test(log)) return "This browser's signing key may not do that.";
  if (/spend limit|SpendLimit/i.test(log)) return "This browser's signing key has used its allowance for today.";
  if (/insufficient funds|insufficient coins/i.test(log)) return "The wallet does not hold enough GNOT for this.";
  return realmSentence(log);
}
