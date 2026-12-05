/**
 * OllamaProvider jest w @kotwica/core (czysty fetch, ten sam działa na telefonie przez LAN).
 * Tu tylko konfiguracja z env dla procesu agenta.
 */
import { DEFAULT_OLLAMA_MODEL, DEFAULT_OLLAMA_URL, OllamaProvider } from "@kotwica/core";

export { DEFAULT_OLLAMA_MODEL, DEFAULT_OLLAMA_URL, OllamaProvider, ToolsUnsupportedError } from "@kotwica/core";

/** KOTWICA_OLLAMA_URL / OLLAMA_HOST, KOTWICA_MODEL, KOTWICA_TOOLS=0 (model bez tool calls → od razu prefetch). */
export function ollamaFromEnv(env: Record<string, string | undefined> = process.env): OllamaProvider {
  const host = env.KOTWICA_OLLAMA_URL ?? env.OLLAMA_HOST;
  const tools = env.KOTWICA_TOOLS === "0" ? false : env.KOTWICA_TOOLS === "1" ? true : undefined;
  return new OllamaProvider({
    baseUrl: host ? (host.startsWith("http") ? host : `http://${host}`) : DEFAULT_OLLAMA_URL,
    model: env.KOTWICA_MODEL || DEFAULT_OLLAMA_MODEL,
    ...(tools !== undefined ? { tools } : {}),
  });
}
