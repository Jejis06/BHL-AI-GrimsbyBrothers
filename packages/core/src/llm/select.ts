import type { LLMProvider, LLMProviderId } from "./types";

/** Kolejność awaryjna (SPEC §7). */
export const LLM_FALLBACK_ORDER: readonly LLMProviderId[] = ["local", "ollama-lan", "gemini"];

/** Parsuje wartość KOTWICA_LLM; domyślnie "local". */
export function parseProviderId(value: string | undefined | null): LLMProviderId {
  const v = (value ?? "").trim();
  return v === "local" || v === "ollama-lan" || v === "gemini" || v === "mock" ? v : "local";
}

/** Zwraca pierwszy gotowy provider: najpierw preferowany, potem wg kolejności awaryjnej. */
export async function pickProvider(
  providers: readonly LLMProvider[],
  preferred?: LLMProviderId,
  order: readonly LLMProviderId[] = LLM_FALLBACK_ORDER,
): Promise<LLMProvider | null> {
  const ids = preferred ? [preferred, ...order.filter((x) => x !== preferred)] : [...order];
  for (const id of ids) {
    const p = providers.find((x) => x.id === id);
    if (!p) continue;
    try {
      if (await p.ready()) return p;
    } catch {
      // provider niedostępny — próbujemy następny
    }
  }
  return null;
}
