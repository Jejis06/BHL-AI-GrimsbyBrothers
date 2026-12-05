import { toLocalIso } from "@kotwica/core";

/**
 * Zegar aplikacji. Normalnie = czas urządzenia. W trybie DEV „symulowana trasa” zegar idzie
 * za znacznikami czasu z GPX (np. 23:30 dla scenariusza nocnego), żeby wyzwalacze T2/T4
 * działały jak w scenariuszu demo (SPEC §14). Jedno miejsce prawdy dla „teraz”.
 */

let simulated: string | null = null;

export function nowIso(): string {
  return simulated ?? toLocalIso(new Date());
}

/** Ustawia symulowany czas (ISO z offsetem) albo null = czas rzeczywisty. */
export function setSimulatedNow(iso: string | null): void {
  simulated = iso;
}

export function isSimulatedClock(): boolean {
  return simulated !== null;
}
