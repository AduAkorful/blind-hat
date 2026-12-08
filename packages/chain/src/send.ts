// Sending a call from a key the caller holds: the checking service's own Flag,
// Restore and relayed Request calls, the app's session key, and test wallets.
import { addressOf, publicKeyOf } from "./key.ts";
import { type Broadcast, ChainError, type Rpc } from "./rpc.ts";
import { type Msg, type MsgCall, encodeTx, isCall, parseCoin, signTx } from "./tx.ts";

/** The most gas one transaction may use (the block limit). */
export const MAX_GAS = 3_000_000_000n;

export interface Sender {
  rpc: Rpc;
  chainId: string;
  key: Uint8Array;
  /**
   * For a session key: the wallet it signs for. Calls name that wallet as
   * caller, and the session's own account gives the number and sequence.
   */
  main?: string;
}

/** The ugnot in a coin list such as "5ugnot,3foo". */
const ugnotOf = (coins: string): bigint =>
  coins
    .split(",")
    .filter((c) => c !== "")
    .map(parseCoin)
    .reduce((n, c) => (c.denom === "ugnot" ? n + c.amount : n), 0n);

/** The key's own address: the wallet, or for a session key the session's address. */
export const senderAddress = (s: Sender): string => addressOf(publicKeyOf(s.key));

/** The wallet that calls: the session's master wallet, or the key's own. */
export const callerAddress = (s: Sender): string => s.main ?? senderAddress(s);

export interface Sent extends Broadcast {
  gasWanted: bigint;
  feeUgnot: bigint;
}

/** Refusals that a fresh account read or gas price may cure. */
const RETRY = /signature verification failed|account sequence|wrong sequence|insufficient fee/i;

interface Signing {
  accountNumber: bigint;
  sequence: bigint;
  /** ugnot the transaction may spend on its fee and storage. */
  spare: bigint;
}

async function signing(s: Sender, sendUgnot: bigint): Promise<Signing> {
  if (s.main === undefined) {
    const a = await s.rpc.account(senderAddress(s));
    return { accountNumber: a.accountNumber, sequence: a.sequence, spare: ugnotOf(a.coins) - sendUgnot };
  }
  const [sess, wallet] = await Promise.all([s.rpc.sessionAccount(s.main, senderAddress(s)), s.rpc.account(s.main)]);
  if (!sess) throw new ChainError("This session key is not registered for this wallet.", "unknown session");
  // A period that has run out starts again at zero on the next spend.
  const used = sess.spendPeriod > 0 && Date.now() / 1000 >= sess.spendReset + sess.spendPeriod ? 0n : sess.spendUsed;
  const left = sess.spendLimit - used - sendUgnot;
  const balance = ugnotOf(wallet.coins) - sendUgnot;
  return { accountNumber: sess.accountNumber, sequence: sess.sequence, spare: left < balance ? left : balance };
}

/**
 * Simulates the message, then sends it with 20% more gas than it used, priced
 * at the chain's gas price. A message that fails in simulation is not sent: it
 * throws ChainError with the chain's message. A moved sequence or a risen gas
 * price is read again and sent once more.
 */
export async function sendMsg(s: Sender, msg: Msg, memo = ""): Promise<Sent> {
  const sendUgnot = isCall(msg) ? ugnotOf(msg.send) : 0n;
  const sessionAddr = s.main === undefined ? "" : senderAddress(s);
  const once = async (): Promise<Sent> => {
    const [acct, price] = await Promise.all([signing(s, sendUgnot), s.rpc.gasPrice()]);
    const fee = (gas: bigint) => (gas * price.ugnot + price.gas - 1n) / price.gas;
    const build = (gas: bigint) =>
      encodeTx(signTx({ msgs: [msg], fee: { gasWanted: gas, gasFee: `${fee(gas)}ugnot` }, signatures: [], memo }, s.key, s.chainId, acct.accountNumber, acct.sequence, sessionAddr));

    // The chain takes the fee before it runs even a simulation, and the storage
    // deposit comes out of what is left. So a lightly funded wallet (or a
    // session near its cap) offers at most half its spare GNOT as gas, keeping
    // the rest for the deposit.
    const affordable = price.ugnot === 0n ? MAX_GAS : acct.spare > 0n ? (acct.spare * price.gas) / price.ugnot / 2n : 0n;
    const sim = await s.rpc.simulate(build(affordable < MAX_GAS ? affordable : MAX_GAS));
    if (sim.error !== null) throw new ChainError(sim.error, sim.log);
    let gasWanted = (sim.gasUsed * 12n) / 10n;
    if (gasWanted > MAX_GAS) gasWanted = MAX_GAS;
    // A lightly funded wallet gives up some of the margin rather than fail to pay.
    if (gasWanted > affordable && affordable >= sim.gasUsed) gasWanted = affordable;
    const res = await s.rpc.broadcast(build(gasWanted));
    return { ...res, gasWanted, feeUgnot: fee(gasWanted) };
  };
  const first = await once();
  if (first.error !== null && RETRY.test(first.log + first.error)) return once();
  return first;
}

/** sendMsg for a realm call, with the caller filled in. */
export function sendCall(s: Sender, msg: Omit<MsgCall, "caller">, memo = ""): Promise<Sent> {
  return sendMsg(s, { ...msg, caller: callerAddress(s) }, memo);
}
