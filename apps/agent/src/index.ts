/**
 * @kotwica/agent — proces Node.
 *
 * Tryby:
 *   npm run agent         → agent ACP po stdio (JetBrains Air), patrz src/acp.ts
 *   npm run agent:serve   → sync server HTTP na LAN (SPEC §9)
 *
 * Env:
 *   KOTWICA_LLM       ollama-lan (domyślnie w ACP) | mock (test bez modelu)
 *   KOTWICA_MODEL     model Ollama (domyślnie SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0)
 *   OLLAMA_HOST / KOTWICA_OLLAMA_URL   adres Ollamy (domyślnie http://localhost:11434)
 *   KOTWICA_PROFILE   ścieżka do profilu JSON (domyślnie data/profiles/jan-kowalski.json)
 *   KOTWICA_LOG       ścieżka do dziennika JSONL (domyślnie data/logs/<profil>.events.jsonl)
 *   KOTWICA_NOW       nadpisanie „teraz” (ISO z offsetem) — do testów/demo
 *   --serve: KOTWICA_PORT (8787), KOTWICA_TOKEN (losowy, zapisany w data/state/token.txt), KOTWICA_STATE_DIR (data/state)
 *
 * UWAGA: w trybie ACP stdout jest kanałem protokołu — logi wyłącznie na stderr.
 */
import { fileURLToPath } from "node:url";
import { APP_NAME, parseProviderId } from "@kotwica/core";
import { log, serveAcpStdio, type AbortableProvider } from "./acp";
import { createDemoMockProvider } from "./llm/demoMock";
import { ollamaFromEnv } from "./llm/OllamaProvider";
import { startSyncServer } from "./serve";
import { ProfileStore } from "./store";


const DEFAULT_HISTORY = fileURLToPath(new URL("../../../data/history/jan-kowalski.events.jsonl", import.meta.url));
const DEFAULT_STATE_DIR = fileURLToPath(new URL("../../../data/state/", import.meta.url));
const DEFAULT_PROFILE = fileURLToPath(new URL("../../../data/profiles/jan-kowalski.json", import.meta.url));

// Nic poza protokołem nie może trafić na stdout.
console.log = console.error;
console.info = console.error;

async function main() {
  const serve = process.argv.includes("--serve");
  const profilePath = process.env.KOTWICA_PROFILE ?? DEFAULT_PROFILE;
  const store = new ProfileStore(profilePath, process.env.KOTWICA_LOG || undefined);
  const profile = await store.load(); // walidacja na starcie

  if (serve) {
    const chatProvider = process.env.KOTWICA_LLM === "mock" ? createDemoMockProvider() : ollamaFromEnv();
    await startSyncServer({
      seedProfilePath: profilePath,
      seedHistoryPath: process.env.KOTWICA_HISTORY ?? DEFAULT_HISTORY,
      provider: chatProvider,
      ...(process.env.KOTWICA_NOW ? { now: () => process.env.KOTWICA_NOW! } : {}),
      stateDir: process.env.KOTWICA_STATE_DIR ?? DEFAULT_STATE_DIR,
      port: Number(process.env.KOTWICA_PORT ?? 8787),
      ...(process.env.KOTWICA_TOKEN ? { token: process.env.KOTWICA_TOKEN } : {}),
    });
    return;
  }

  const providerId = process.env.KOTWICA_LLM ? parseProviderId(process.env.KOTWICA_LLM) : "ollama-lan";
  let provider: AbortableProvider;
  if (providerId === "mock") {
    provider = createDemoMockProvider();
  } else {
    if (providerId !== "ollama-lan") log(`provider "${providerId}" niedostępny na desktopie — używam ollama-lan`);
    const ollama = ollamaFromEnv();
    if (!(await ollama.ready())) {
      log(`UWAGA: Ollama (${ollama.baseUrl}) nie odpowiada albo brak modelu ${ollama.model}. Uruchom: ollama pull ${ollama.model}`);
    }
    provider = ollama;
  }

  const fixedNow = process.env.KOTWICA_NOW;
  log(`provider=${provider.id} profil=${profile.identity.firstName} ${profile.identity.lastName} (${profilePath}) dziennik=${store.logPath}`);
  await serveAcpStdio({ provider, store, ...(fixedNow ? { now: () => fixedNow } : {}) });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
