// Where the browser keeps what must survive a closed tab: round secrets, the
// session key, rounds it knows. The app passes an IndexedDB vault; Node and
// tests use the memory one.

export interface Vault {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Keys that start with prefix. */
  keys(prefix: string): Promise<string[]>;
}

export function memoryVault(): Vault & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    put: async (k, v) => void data.set(k, v),
    delete: async (k) => void data.delete(k),
    keys: async (prefix) => [...data.keys()].filter((k) => k.startsWith(prefix)),
  };
}
