import { normalizePl } from "@kotwica/core";

/**
 * Zabezpieczenia jakości odpowiedzi małego modelu (Bielik 1.5B na telefonie).
 * Zmierzone (Ollama, ten sam GGUF): przy promptcie ~3,4 tys. tokenów 1.5B prawie zawsze
 * odbija pytanie jako "say" ("Co się dzieje?" → "Co się dzieje?"), a w decyzjach kopiuje "..." ze wzoru JSON.
 * Pacjent nie może usłyszeć własnego pytania ani "..." — wtedy aplikacja używa szablonu.
 */

const norm = (s: string) => normalizePl(s).replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();

/** Tekst bez treści: brak choćby jednego słowa (np. "...", "—"). */
export function isContentless(text: string): boolean {
  return !/\p{L}{3}/u.test(text);
}

/** Czy odpowiedź modelu jest (prawie) powtórzeniem wypowiedzi użytkownika. */
export function isEcho(answer: string, userText: string): boolean {
  const a = norm(answer);
  const u = norm(userText);
  if (!a || !u) return false;
  if (a === u) return true;
  // np. "Dzień dobry, Panie Janie! Jak się dziś czujesz?" — prawie całe pytanie, mało nowych słów
  const aw = a.split(" ");
  const uw = new Set(u.split(" "));
  const fresh = aw.filter((w) => !uw.has(w)).length;
  return aw.length > 0 && fresh / aw.length < 0.25 && aw.length <= uw.size + 3;
}

/** Krótszy prompt dla modelu w telefonie (prefill na CPU/małym GPU kosztuje najwięcej). */
export const LOCAL_PROMPT_OPTIONS = { prefetchDays: 1, promptGuidelines: 1 } as const;
