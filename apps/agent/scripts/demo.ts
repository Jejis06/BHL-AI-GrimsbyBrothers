/**
 * Demo opiekunki jedną komendą (prezentacja, przystanki 7–8 mapy skarbów).
 *
 *   npm run demo                                  # „teraz” = niedziela 6.12, 10:40 (pan Jan powinien być na mszy)
 *   npm run demo -- 2026-12-06T11:45:00+01:00     # inny moment dnia
 *
 * Token parowania jest stały (KOTWICA_TOKEN, domyślnie „wracamy-demo-0612”), więc restart nie rozparowuje telefonu.
 * Robi: świeży stan demo (data/state/demo, poza gitem; profil + 14 dni historii), serwer synchronizacji z ustalonym
 * „teraz”, panel opiekunki (Vite) i rozgrzanie Bielika w Ollamie, żeby pierwsza odpowiedź na scenie nie czekała
 * na wczytanie modelu. Ctrl+C zamyka wszystko.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ollamaFromEnv } from "../src/llm/OllamaProvider";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const now = process.argv[2] ?? "2026-12-06T10:40:00+01:00";
const stateDir = `${root}data/state/demo`;
const port = process.env.KOTWICA_PORT ?? "8787";
// stały token demo: telefon sparowany raz zostaje sparowany po każdym restarcie `npm run demo` (sieć lokalna, dane fikcyjne)
const token = process.env.KOTWICA_TOKEN ?? "wracamy-demo-0612";
const children: ChildProcess[] = [];
const log = (s: string) => console.error(`[demo] ${s}`);

await rm(stateDir, { recursive: true, force: true });
log(`stan demo wyczyszczony: ${stateDir}`);

const ollama = ollamaFromEnv();
const ollamaOk = await ollama.ready();
if (!ollamaOk) log(`UWAGA: Ollama/${ollama.model} niedostępny — czat w panelu nie odpowie (mapa, Tropiciel i raport działają bez modelu).`);

const run = (name: string, cmd: string, args: string[], env: Record<string, string> = {}) => {
  const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "inherit", "inherit"] });
  p.on("exit", (code) => log(`${name} zakończony (${code ?? "sygnał"})`));
  children.push(p);
  return p;
};

run("serwer", "npm", ["run", "agent:serve"], { KOTWICA_STATE_DIR: stateDir, KOTWICA_NOW: now, KOTWICA_PORT: port, KOTWICA_TOKEN: token });
run("panel", "npm", ["run", "panel"]);

// czekamy na serwer, potem rozgrzewamy model (pierwsze wczytanie Bielika trwa kilka–kilkanaście sekund)
for (let i = 0; i < 60; i++) {
  const ok = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);
  if (ok) break;
  await new Promise((r) => setTimeout(r, 500));
}
if (ollamaOk) {
  const t = Date.now();
  await ollama.chat({ messages: [{ role: "user", content: "Odpowiedz jednym słowem: gotowe." }], maxTokens: 5 }).catch(() => undefined);
  log(`Bielik rozgrzany (${((Date.now() - t) / 1000).toFixed(1)} s)`);
}

log(`gotowe. „Teraz” w demo: ${now}`);
log("Panel opiekunki: http://127.0.0.1:5173");
log("  1) Mapa i analityka — gdzie tata bywa, nowe miejsce (kawiarnia), alarmy w nocy");
log("  2) Gdzie jest tata? — ranking ze źródłami + Raport dla policji (Drukuj / PDF)");
log("  3) Asystent — „Tata nie wrócił do domu. Gdzie może być?” (ok. 30 s na M4)");
log("Ctrl+C zamyka serwer i panel.");

const stop = () => {
  for (const c of children) c.kill("SIGTERM");
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
await new Promise(() => undefined);
