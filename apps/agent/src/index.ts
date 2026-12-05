/**
 * @kotwica/agent — proces Node.
 *
 * Tryby:
 *   npm run agent         → agent ACP po stdio (JetBrains Air)
 *   npm run agent:serve   → sync server HTTP na LAN (SPEC §9)
 *
 * TODO(B1): ACP po stdio — oficjalne SDK TS (sprawdzić aktualną nazwę paczki na npm:
 *   @agentclientprotocol/sdk, dawniej @zed-industries/agent-client-protocol),
 *   OllamaProvider implementujący LLMProvider z @kotwica/core, runAgentTurn,
 *   zapisy do profilu przez session/request_permission (SPEC §8).
 * TODO(B4): sync server: GET/PUT /profile, POST/GET /events, POST /tasks, parowanie QR + token.
 *
 * UWAGA: w trybie ACP stdout jest kanałem protokołu — logi wyłącznie na stderr.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { APP_NAME, parseProfile, parseProviderId } from "@kotwica/core";

const DEFAULT_PROFILE = fileURLToPath(new URL("../../../data/profiles/jan-kowalski.json", import.meta.url));

async function main() {
  const serve = process.argv.includes("--serve");
  const profilePath = process.env.KOTWICA_PROFILE ?? DEFAULT_PROFILE;
  const profile = parseProfile(JSON.parse(await readFile(profilePath, "utf8")));
  const provider = parseProviderId(process.env.KOTWICA_LLM);

  console.error(
    `[${APP_NAME} agent] tryb=${serve ? "serve" : "acp"} provider=${provider} profil=${profile.identity.firstName} ${profile.identity.lastName}`,
  );
  console.error(serve ? "TODO(B4): sync server jeszcze niezaimplementowany." : "TODO(B1): ACP jeszcze niezaimplementowane.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
