// Local play only: sign as one of nine throwaway keys kept in this browser, so
// one person can play a whole round on gnodev from several tabs. App.tsx loads
// this file only in `vite dev` with VITE_TEST_KEYS=1, and a test checks that no
// production build contains it.
import { addressOf, keyFromHex, keyToHex, newKey, publicKeyOf } from "@blind-hat/chain";
import { keySigner } from "@blind-hat/client";
import { useEffect, useState } from "react";
import { useServices, useWallet } from "./context.tsx";
import s from "./TestKeys.module.css";

/** Found by the build test; it must never reach a production bundle. */
export const TEST_KEYS_MARKER = "bh-test-keys";

const COUNT = 9;

interface Row {
  n: number;
  hex: string;
  address: string;
  balance: bigint | null;
}

export default function TestKeys() {
  const sv = useServices();
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);

  // A reload forgets the signer; pick the same test key up again, as Adena would reconnect.
  useEffect(() => {
    if (sv.cfg.network !== "local" || wallet.status !== "known" || wallet.kind !== "key") return;
    void (async () => {
      for (let n = 1; n <= COUNT; n++) {
        const hex = await sv.vault.get(`bh1:testkey:${sv.cfg.chainId}:${n}`);
        if (hex && addressOf(publicKeyOf(keyFromHex(hex))) === wallet.address) return sv.useSigner(keySigner(sv.rpc, sv.cfg.chainId, keyFromHex(hex)));
      }
    })();
  }, [sv, wallet.status, wallet.kind, wallet.address]);

  useEffect(() => {
    if (!open || sv.cfg.network !== "local") return;
    let live = true;
    void (async () => {
      const out: Row[] = [];
      for (let n = 1; n <= COUNT; n++) {
        const at = `bh1:testkey:${sv.cfg.chainId}:${n}`;
        let hex = await sv.vault.get(at);
        if (!hex) await sv.vault.put(at, (hex = keyToHex(newKey())));
        const address = addressOf(publicKeyOf(keyFromHex(hex)));
        out.push({ n, hex, address, balance: await sv.reads.balance(address).catch(() => null) });
      }
      if (live) setRows(out);
    })();
    return () => {
      live = false;
    };
  }, [open, sv]);

  if (sv.cfg.network !== "local") return null;

  const fund = (addr: string) =>
    `gnokey maketx send -send 10000000ugnot -to ${addr} -gas-fee 1000000ugnot -gas-wanted 2000000 -chainid ${sv.cfg.chainId} -remote ${sv.cfg.rpc} -broadcast test1`;

  return (
    <div className={s.dock} data-marker={TEST_KEYS_MARKER}>
      <button type="button" className={s.toggle} aria-expanded={open} onClick={() => setOpen(!open)}>
        Local play{wallet.kind === "key" ? ` · ${wallet.address?.slice(0, 8)}…` : ""}
      </button>
      {open ? (
        <div className={s.panel}>
          <p className={s.note}>Throwaway keys for gnodev, kept in this browser. Fund one from test1 with the line beside it.</p>
          <ol className={s.list}>
            {rows.map((r) => (
              <li key={r.n} className={wallet.address === r.address ? s.on : undefined}>
                <button type="button" onClick={() => void sv.useSigner(keySigner(sv.rpc, sv.cfg.chainId, keyFromHex(r.hex)))}>
                  Sign as key {r.n}
                </button>
                <code title={r.address}>{r.address}</code>
                <span>{r.balance === null ? "?" : `${Number(r.balance) / 1e6} GNOT`}</span>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(fund(r.address))}>
                  Copy fund line
                </button>
              </li>
            ))}
          </ol>
          {wallet.status === "ready" ? (
            <button type="button" onClick={() => void sv.forgetWallet()}>
              Sign out
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
