// The Blind Hat realm as seen from outside: where it lives, its round JSON
// (`api/round/<id>`), and the calls the checker and the service send.
import { toBase64 } from "@blind-hat/crypto";
import type { Rpc } from "./rpc.ts";
import { MSG_CALL, type MsgCall } from "./tx.ts";

export interface Network {
  rpc: string;
  chainId: string;
}

/** Known networks. A deployment's realm path depends on its publisher. */
export const NETWORKS: Record<string, Network> = {
  local: { rpc: "http://127.0.0.1:26657", chainId: "dev" },
  onyx: { rpc: "https://rpc.onyx.testnets.gno.land:443", chainId: "onyx-1" },
  mainnet: { rpc: "https://rpc.gno.land:443", chainId: "gnoland-1" },
};

/** gnodev's default test1 address, which the sources use. */
export const TEST1 = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5";

export const realmPath = (publisher: string): string => `gno.land/r/${publisher}/blindhat/v1`;

export type ChangeKind = "join" | "leave" | "mix";

/** One change to the hat, as the realm records it. Hashes are hex. */
export interface ChangeView {
  step: number;
  redraws: number;
  kind: ChangeKind;
  who: string;
  before: string;
  after: string;
  proof: string;
  height: number;
  time: number;
}

export interface MemberView {
  addr: string;
  name: string;
  wish: string;
  x: string;
  y: string;
  saltHash: string;
  salt: string;
  joinPos: number;
  mixPos: number;
  done: boolean;
  owesMix: boolean;
  /** Why they are out: "left", "removed", "absent" or "cheated"; "" while in. */
  out: string;
  asked: boolean;
  opened: boolean;
  pieces: string;
  openHeight: number;
  guess: string;
  card: number;
  keepsake: string;
  keptName: string;
  keptAt: number;
  claimed: boolean;
}

export interface RequestView {
  addr: string;
  name: string;
  link: string;
  status: "pending" | "approved" | "declined";
  relayer: string;
  at: number;
}

export interface FlagView {
  by: string;
  offender: string;
  part: string;
  time: number;
}

/** A round as `Render("api/round/<id>")` gives it. */
export interface RoundView {
  id: number;
  host: string;
  occasion: string;
  /** The design id the round's keepsakes are drawn in. */
  design: string;
  /** The host's theme key; "" lets the round seed pick. */
  theme: string;
  /** The realm that draws the design. */
  designPath: string;
  title: string;
  rules: string;
  registerBy: number;
  drawBy: number;
  exchangeAt: number;
  revealAt: number;
  starter: number;
  referrer: string;
  createdAt: number;
  cancelled: boolean;
  gasPot: number;
  /** What the gas pot pays whoever relays a link request. */
  relayFee: number;
  detectivePot: number;
  startedAt: number;
  roundSeed: string;
  refunded: boolean;
  phase: string;
  step: number;
  redraws: number;
  mixFrom: number;
  waiting: boolean;
  want: string;
  lastChange: number;
  hatHash: string;
  /** The current hat, base64. */
  hat: string;
  invited: { addr: string; via: string }[];
  links: { key: string; state: string }[];
  requests: RequestView[];
  members: MemberView[];
  live: ChangeView[];
  history: ChangeView[];
  flags: FlagView[];
  winners: string[];
  prizeFixed: boolean;
  share: number;
}

export class NoRound extends Error {}

export async function readRound(rpc: Rpc, pkg: string, id: number): Promise<RoundView> {
  let s: string;
  try {
    s = await rpc.qrender(pkg, `api/round/${id}`);
  } catch (e) {
    if (/round|not found|no such/i.test((e as Error).message)) throw new NoRound(`round ${id} not found`);
    throw e;
  }
  return JSON.parse(s) as RoundView;
}

/** The newest rounds on the realm's home page (twenty at most), newest first, with titles as the page escapes them. */
export async function recentRounds(rpc: Pick<Rpc, "qrender">, pkg: string): Promise<{ id: number; title: string }[]> {
  const page = await rpc.qrender(pkg, "");
  return [...page.matchAll(/^- \[(.*)\]\(:round\/(\d+)\): [^\n]*$/gm)].map((m) => ({ id: Number(m[2]), title: m[1]! }));
}

/** Occasions, designs and awards, as `Render("api/designs")` gives them. */
export interface DesignsView {
  occasions: { key: string; label: string; default: string }[];
  designs: { id: string; path: string; kind: "keepsake" | "award"; occasions: string[]; from: number; until: number; retired: boolean }[];
  awards: { key: string; label: string; design: string; granter: string }[];
}

/** A wallet as `Render("api/wallet/<address>")` gives it. */
export interface WalletView {
  addr: string;
  nickname: string;
  wishlist: string;
  facts: Record<string, number>;
  awards: { key: string; label: string; token: string; designPath: string; name: string; at: number }[];
  /** Launch awards the wallet's record lets it claim now. */
  claimable: string[];
}

export async function readDesigns(rpc: Rpc, pkg: string): Promise<DesignsView> {
  return JSON.parse(await rpc.qrender(pkg, "api/designs")) as DesignsView;
}

export async function readWallet(rpc: Rpc, pkg: string, addr: string): Promise<WalletView> {
  return JSON.parse(await rpc.qrender(pkg, `api/wallet/${addr}`)) as WalletView;
}

/** The members still in the round, in registration order. */
export const activeMembers = (r: RoundView): MemberView[] => r.members.filter((m) => m.out === "");

// --- Calls

export function realmCall(caller: string, pkg: string, func: string, args: string[], send = ""): MsgCall {
  return { typeUrl: MSG_CALL, caller, send, maxDeposit: "", pkgPath: pkg, func, args };
}

/** The parts Flag accepts. */
export type FlagPart = "lock" | "mix" | "unlock" | "hat";

/** Flag(id, step, part, k, before, proof, after). */
export const flagArgs = (id: number, step: number, part: FlagPart, k: number, before: Uint8Array, proof: Uint8Array, after: Uint8Array): string[] => [
  String(id),
  String(step),
  part,
  String(k),
  toBase64(before),
  toBase64(proof),
  toBase64(after),
];

/** FlagOpen(id, who, k, pieces). */
export const flagOpenArgs = (id: number, who: string, k: number, pieces: Uint8Array): string[] => [String(id), who, String(k), toBase64(pieces)];

/** Restore(id, hat). */
export const restoreArgs = (id: number, hat: Uint8Array): string[] => [String(id), toBase64(hat)];

/** Request(id, who, name, linkKey, sig). */
export const requestArgs = (id: number, who: string, name: string, linkKey: Uint8Array, sig: Uint8Array): string[] => [
  String(id),
  who,
  name,
  toBase64(linkKey),
  toBase64(sig),
];
