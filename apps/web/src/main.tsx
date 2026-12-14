import "@fontsource-variable/rethink-sans/wght.css";
import "@fontsource/nanum-pen-script/latin.css";
import "./ui/tokens.css";
import "./ui/base.css";
import { type SignerKind, configFromEnv } from "@blind-hat/client";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { LastGuard } from "./screens/Crash.tsx";
import { ServicesProvider } from "./app/context.tsx";
import { Services } from "./app/services.ts";
import { workerJobs } from "./platform/jobs.ts";
import { indexedDbVault } from "./platform/vault.ts";

async function boot(): Promise<Services> {
  const cfg = configFromEnv(import.meta.env);
  const vault = await indexedDbVault();
  const saved = await vault.get(Services.knownKey(cfg.chainId));
  let known: { address: string; kind: SignerKind } | null = null;
  try {
    known = saved ? (JSON.parse(saved) as { address: string; kind: SignerKind }) : null;
  } catch {
    known = null;
  }
  const services = new Services(cfg, vault, workerJobs(), known);
  void services.reconnect();
  return services;
}

const root = createRoot(document.getElementById("root")!);

boot().then(
  (services) =>
    root.render(
      <StrictMode>
        <LastGuard>
          <ServicesProvider services={services}>
            <App />
          </ServicesProvider>
        </LastGuard>
      </StrictMode>,
    ),
  (e: unknown) => {
    // Only a broken build configuration or a browser without IndexedDB lands here.
    const p = document.createElement("p");
    p.className = "boot-error";
    p.textContent = `Blind Hat could not start: ${e instanceof Error ? e.message : String(e)}`;
    document.getElementById("root")!.replaceChildren(p);
  },
);
