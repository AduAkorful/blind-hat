import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MSG_CALL, type MsgCall, addressOf, decodeTx, encodeTx, isCall, newKey, publicKeyOf, signTx, verifySignature } from "../src/index.ts";

// Two transactions signed by gnokey with gnodev's test1 key and read back from
// gnodev's blocks: one with coins, two arguments and a memo, one with an empty
// argument and no memo.
const data = JSON.parse(readFileSync(new URL("./data/txs.json", import.meta.url), "utf8")) as {
  chainId: string;
  accountNumber: string;
  txs: { sequence: string; bytes: string; signed: { msg: Record<string, unknown>[]; fee: { gas_wanted: string; gas_fee: string }; memo: string; signatures: { pub_key: { value: string }; signature: string }[] } }[];
};
const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

describe("transactions", () => {
  for (const [i, t] of data.txs.entries()) {
    it(`decodes and re-encodes captured transaction ${i} byte for byte`, () => {
      const bytes = b64(t.bytes);
      const tx = decodeTx(bytes);
      expect(encodeTx(tx)).toEqual(bytes);

      const want = t.signed.msg[0]!;
      const m = tx.msgs[0] as MsgCall;
      expect(isCall(m)).toBe(true);
      expect(m.typeUrl).toBe(MSG_CALL);
      expect(m.caller).toBe(want.caller);
      expect(m.send).toBe(want.send);
      expect(m.maxDeposit).toBe(want.max_deposit);
      expect(m.pkgPath).toBe(want.pkg_path);
      expect(m.func).toBe(want.func);
      expect(m.args).toEqual(want.args);
      expect(tx.fee.gasWanted).toBe(BigInt(t.signed.fee.gas_wanted));
      expect(tx.fee.gasFee).toBe(t.signed.fee.gas_fee);
      expect(tx.memo).toBe(t.signed.memo);
      expect(tx.signatures[0]!.pubKey!.key).toEqual(b64(t.signed.signatures[0]!.pub_key.value));
      expect(tx.signatures[0]!.signature).toEqual(b64(t.signed.signatures[0]!.signature));
      expect(addressOf(tx.signatures[0]!.pubKey!.key)).toBe(m.caller);
    });

    it(`builds the payload gnokey signed for transaction ${i}`, () => {
      const tx = decodeTx(b64(t.bytes));
      expect(verifySignature(tx, 0, data.chainId, BigInt(data.accountNumber), BigInt(t.sequence))).toBe(true);
      expect(verifySignature(tx, 0, data.chainId, BigInt(data.accountNumber), BigInt(t.sequence) + 1n)).toBe(false);
      expect(verifySignature(tx, 0, "onyx-1", BigInt(data.accountNumber), BigInt(t.sequence))).toBe(false);
    });
  }

  it("signs with its own keys", () => {
    const key = newKey();
    const caller = addressOf(publicKeyOf(key));
    const call: MsgCall = { typeUrl: MSG_CALL, caller, send: "", maxDeposit: "", pkgPath: "gno.land/r/x", func: "F", args: ["a<b>&c", "", "é"] };
    const tx = signTx({ msgs: [call], fee: { gasWanted: 1_000_000n, gasFee: "1000ugnot" }, signatures: [], memo: "" }, key, "dev", 7n, 3n);
    expect(verifySignature(tx, 0, "dev", 7n, 3n)).toBe(true);
    const again = decodeTx(encodeTx(tx));
    expect(again).toEqual(tx);
    expect(verifySignature(again, 0, "dev", 7n, 3n)).toBe(true);
  });
});
