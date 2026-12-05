import { OllamaProvider, pickProvider, type LLMProvider, type ToolStrategy } from "@kotwica/core";
import { getAppState } from "../store/appStore";
import { getActiveProvider, getLlmState } from "./llmService";

/**
 * Wybór providera do rozmowy (SPEC §7): preferowany z ustawień, potem kolejność awaryjna
 * local → ollama-lan, a na końcu MockProvider (tryb zapasowy). Wszystko lokalnie — bez chmury (ADR 0001).
 */
export async function resolveChatProvider(): Promise<LLMProvider> {
  const { settings } = getAppState();
  const candidates: LLMProvider[] = [];
  if (getLlmState().status === "ready") candidates.push(getActiveProvider());
  candidates.push(new OllamaProvider({ baseUrl: settings.ollamaUrl, model: settings.ollamaModel, tools: false }));
  const preferred = settings.provider === "local" || settings.provider === "ollama-lan" ? settings.provider : "local";
  return (await pickProvider(candidates, preferred)) ?? getActiveProvider();
}

/**
 * Bielik (llama.rn i Ollama) nie obsługuje natywnych tool calls → prefetch: kod woła narzędzia
 * read-only z góry i wkleja wyniki ze źródłami.
 */
export function toolStrategyFor(_provider: LLMProvider): ToolStrategy {
  return "prefetch";
}

export const PROVIDER_LABEL: Record<LLMProvider["id"], string> = {
  local: "model w telefonie",
  "ollama-lan": "komputer w domu (Ollama)",
  gemini: "—",
  mock: "tryb zapasowy",
};
