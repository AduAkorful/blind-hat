// Sending a realm call from a key the caller holds: the checking service's
// own Flag, Restore and relayed Request calls.
import { addressOf, publicKeyOf } from "./key.ts";
import { type Broadcast, ChainError, type Rpc } from "./rpc.ts";
import { type MsgCall, encodeTx, parseCoin, signTx } from "./tx.ts";

/** The most gas one transaction may use (the block limit). */
export const MAX_GAS = 3_000_000_000n;

export interface Sender {
  rpc: Rpc;
  chainId: string;
  key: Uint8Array;
}

/** The ugnot in a coin list such as "5ugnot,3foo". */
const ugnotOf = (coins: string): bigint =>
  coins
    .split(",")
    .filter((c) => c !== "")
    .map(parseCoin)
    .reduce((n, c) => (c.denom === "ugnot" ? n + c.amount : n), 0n);

export const senderAddress = (s: Sender): string => addressOf(publicKeyOf(s.key));

export interface Sent extends Broadcast {
  gasWanted: bigint;
  feeUgnot: bigint;
}

/**
 * Simulates the call, then sends it with 20% more gas than it used, priced at
 * the chain's gas price. A call that fails in simulation is not sent: it
 * throws ChainError with the realm's message.
 */
export async function sendCall(s: Sender, msg: Omit<MsgCall, "caller">, memo = ""): Promise<Sent> {
  const caller = senderAddress(s);
  const call: MsgCall = { ...msg, caller };
  const [acct, price] = await Promise.all([s.rpc.account(caller), s.rpc.gasPrice()]);
  const fee = (gas: bigint) => (gas * price.ugnot + price.gas - 1n) / price.gas;
  const build = (gas: bigint) =>
    encodeTx(signTx({ msgs: [call], fee: { gasWanted: gas, gasFee: `${fee(gas)}ugnot` }, signatures: [], memo }, s.key, s.chainId, acct.accountNumber, acct.sequence));

  // The chain takes the fee before it runs even a simulation, and the storage
  // deposit comes out of what is left. So a wallet holding only a starter
  // amount offers at most half its spare GNOT as gas, keeping the rest for
  // the deposit.
  const spare = ugnotOf(acct.coins) - ugnotOf(call.send);
  const affordable = price.ugnot === 0n ? MAX_GAS : spare > 0n ? (spare * price.gas) / price.ugnot / 2n : 0n;
  const sim = await s.rpc.simulate(build(affordable < MAX_GAS ? affordable : MAX_GAS));
  if (sim.error !== null) throw new ChainError(sim.error, sim.log);
  let gasWanted = (sim.gasUsed * 12n) / 10n;
  if (gasWanted > MAX_GAS) gasWanted = MAX_GAS;
  // A lightly funded wallet gives up some of the margin rather than fail to pay.
  if (gasWanted > affordable && affordable >= sim.gasUsed) gasWanted = affordable;
  const res = await s.rpc.broadcast(build(gasWanted));
  return { ...res, gasWanted, feeUgnot: fee(gasWanted) };
}
