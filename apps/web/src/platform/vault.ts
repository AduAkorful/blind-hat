// The browser's vault: one IndexedDB object store of strings. It keeps round
// secrets, the session key and the rounds this browser knows, so a closed tab
// loses nothing. Asks the browser to keep it through storage pressure.
import type { Vault } from "@blind-hat/client";

const DB = "blind-hat";
const STORE = "vault";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(db: IDBDatabase, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = f(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function indexedDbVault(): Promise<Vault> {
  const db = await open();
  // Without this, a browser may clear the store when space runs low.
  void navigator.storage?.persist?.().catch(() => false);
  return {
    get: async (k) => ((await run(db, "readonly", (s) => s.get(k))) as string | undefined) ?? null,
    put: async (k, v) => void (await run(db, "readwrite", (s) => s.put(v, k))),
    delete: async (k) => void (await run(db, "readwrite", (s) => s.delete(k))),
    keys: async (prefix) => {
      const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
      return (await run(db, "readonly", (s) => s.getAllKeys(range))).map(String);
    },
  };
}
