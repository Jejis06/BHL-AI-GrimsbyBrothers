import { GeminiProvider, OllamaProvider, pickProvider, type LLMProvider, type ToolStrategy } from "@kotwica/core";
import { getAppState, getGeminiKey } from "../store/appStore";
import { getActiveProvider, getLlmState } from "./llmService";

/**
 * Wybór providera do rozmowy (SPEC §7): preferowany z ustawień, potem kolejność awaryjna
 * local → ollama-lan → gemini, a na końcu MockProvider (tryb zapasowy, aplikacja działa dalej).
 */
export async function resolveChatProvider(): Promise<LLMProvider> {
  const { settings } = getAppState();
  const candidates: LLMProvider[] = [];
  if (getLlmState().status === "ready") candidates.push(getActiveProvider());
  candidates.push(new OllamaProvider({ baseUrl: settings.ollamaUrl, model: settings.ollamaModel, tools: false }));
  const key = await getGeminiKey().catch(() => null);
  // Gemini: awaryjny, tylko dane syntetyczne (SPEC §1 p. 6).
  if (key) candidates.push(new GeminiProvider({ apiKey: key }));
  return (await pickProvider(candidates, settings.provider)) ?? getActiveProvider();
}

/**
 * Bielik (llama.rn i Ollama) nie obsługuje natywnych tool calls → prefetch: kod woła narzędzia
 * read-only z góry i wkleja wyniki ze źródłami. Gemini: native z automatycznym fallbackiem.
 */
export function toolStrategyFor(provider: LLMProvider): ToolStrategy {
  return provider.id === "gemini" ? "auto" : "prefetch";
}

export const PROVIDER_LABEL: Record<LLMProvider["id"], string> = {
  local: "model w telefonie",
  "ollama-lan": "komputer w domu (Ollama)",
  gemini: "Gemini (awaryjnie)",
  mock: "tryb zapasowy",
};
