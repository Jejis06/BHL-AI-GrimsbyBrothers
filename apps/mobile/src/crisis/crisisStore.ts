import { useSyncExternalStore } from "react";
import type { IntentResult } from "@kotwica/core";

/**
 * Tryb kryzysowy (pivot, A5): ekran Tłumacza (opcje) i ekran Nawigatora (trasa).
 * Wejście: przycisk „Pomóż mi” na ekranie Start albo z panelu alarmu (L1+).
 */
export interface CrisisState {
  open: boolean;
  screen: "crisis" | "navigator";
  /** Cel Nawigatora (place id z profilu). */
  placeId: string | null;
  /** Skąd wejście (do dziennika). */
  origin: "home" | "alarm" | "chat";
  /** Ostatnia rozpoznana intencja i słowa pacjenta (do SMS-a Łącznika). */
  intent: IntentResult | null;
  words: string;
}

let st: CrisisState = { open: false, screen: "crisis", placeId: null, origin: "home", intent: null, words: "" };
const listeners = new Set<() => void>();
const set = (patch: Partial<CrisisState>) => {
  st = { ...st, ...patch };
  listeners.forEach((l) => l());
};

/** Otwiera Tłumacza. `words` — słowa pacjenta wpisane gdzie indziej (np. na ekranie alarmu): Tłumacz od razu je rozpozna. */
export function openCrisis(origin: CrisisState["origin"], words?: string): void {
  set({ open: true, screen: "crisis", origin, placeId: null, ...(words ? { words, intent: null } : {}) });
}

export function openNavigator(placeId: string): void {
  set({ open: true, screen: "navigator", placeId });
}

export function backToCrisis(): void {
  set({ screen: "crisis", placeId: null });
}

export function closeCrisis(): void {
  set({ open: false, screen: "crisis", placeId: null, intent: null, words: "" });
}

export function setCrisisIntent(intent: IntentResult | null, words: string): void {
  set({ intent, words });
}

export function getCrisis(): CrisisState {
  return st;
}

export function useCrisis(): CrisisState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => st,
  );
}
