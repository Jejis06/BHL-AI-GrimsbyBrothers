import { toLocalIso } from "@kotwica/core";

/**
 * Zegar aplikacji. Normalnie = czas urządzenia. W trybie DEV „symulowana trasa” zegar idzie
 * za znacznikami czasu z GPX (np. 23:30 dla scenariusza nocnego), żeby wyzwalacze T2/T4
 * działały jak w scenariuszu demo (SPEC §14). Jedno miejsce prawdy dla „teraz”.
 */

/** Przesunięcie symulowanego zegara względem czasu urządzenia (ms) albo null = czas rzeczywisty. */
let offsetMs: number | null = null;

export function nowIso(): string {
  return toLocalIso(new Date(Date.now() + (offsetMs ?? 0)));
}

/**
 * Ustawia symulowany czas (ISO z offsetem) albo null = czas rzeczywisty.
 * Między punktami trasy i po jej końcu zegar płynie dalej od ostatniego punktu (tempo 1×),
 * żeby limity drabiny („brak odpowiedzi w X min”) działały także po zakończeniu trasy GPX.
 */
export function setSimulatedNow(iso: string | null): void {
  offsetMs = iso === null ? null : Date.parse(iso) - Date.now();
}

export function isSimulatedClock(): boolean {
  return offsetMs !== null;
}
