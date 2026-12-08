/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_NETWORK?: string;
  readonly VITE_RPC_URL?: string;
  readonly VITE_CHAIN_ID?: string;
  readonly VITE_REALM?: string;
  readonly VITE_PUBLISHER?: string;
  readonly VITE_BACKEND_URL?: string;
  /** "1" adds the local-play switch to sign as test keys. Only `vite dev` on the local chain reads it. */
  readonly VITE_TEST_KEYS?: string;
}
