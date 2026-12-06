import { useSyncExternalStore } from "react";
import { Directory, File, Paths } from "expo-file-system";
import { EventSchema, parseProfile, type Event, type LLMProviderId, type Profile } from "@kotwica/core";
import { demoProfile } from "../profile";

/**
 * Lokalny stan aplikacji (SPEC §3): profil, dziennik zdarzeń (append-only), ustawienia.
 * Trzymane jako pliki JSON w <Documents>/state/ — najprostsze i bez dodatkowych natywnych zależności.
 */

export interface AppSettings {
  provider: LLMProviderId;
  /** Ollama na Macu w tej samej sieci, np. http://192.168.1.10:11434 (w symulatorze działa localhost). */
  ollamaUrl: string;
  ollamaModel: string;
  ttsEnabled: boolean;
  /** Limit czasu decyzji LLM w drabinie (ms); null = automatycznie wg urządzenia (docs/DECISION.md). */
  decisionTimeoutMs: number | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  provider: "local",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0",
  ttsEnabled: true,
  decisionTimeoutMs: null,
};

export interface AppState {
  ready: boolean;
  profile: Profile;
  events: Event[];
  settings: AppSettings;
}

let state: AppState = {
  ready: false,
  profile: demoProfile,
  events: [],
  settings: DEFAULT_SETTINGS,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<AppState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

function stateDir(): Directory {
  const dir = new Directory(Paths.document, "state");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}
const file = (name: string) => new File(stateDir(), name);

export function writeJson(name: string, value: unknown): void {
  const f = file(name);
  if (!f.exists) f.create();
  f.write(JSON.stringify(value));
}

export async function readJson(name: string): Promise<unknown | undefined> {
  const f = file(name);
  if (!f.exists) return undefined;
  try {
    return JSON.parse(await f.text());
  } catch {
    return undefined;
  }
}

/** Wczytuje stan z dysku. Profil startowy = data/profiles/jan-kowalski.json (do czasu synchronizacji, A-sync). */
export async function initStore(): Promise<void> {
  if (state.ready) return;
  let profile = demoProfile;
  const rawProfile = await readJson("profile.json");
  if (rawProfile) {
    try {
      profile = parseProfile(rawProfile);
    } catch {
      // uszkodzony plik — wracamy do profilu startowego, nie wywracamy aplikacji
    }
  }
  const rawEvents = await readJson("events.json");
  const events = Array.isArray(rawEvents) ? rawEvents.flatMap((e) => (EventSchema.safeParse(e).success ? [e as Event] : [])) : [];
  const rawSettings = (await readJson("settings.json")) as Partial<AppSettings> | undefined;
  const settings = { ...DEFAULT_SETTINGS, ...(rawSettings ?? {}) };
  // provider "gemini" usunięty z projektu (pivot) — stare ustawienie wraca do modelu w telefonie
  if ((settings.provider as string) === "gemini") settings.provider = "local";
  set({ ready: true, profile, events, settings });
}

export function getAppState(): AppState {
  return state;
}

export function useAppState(): AppState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}

export function setProfile(profile: Profile): void {
  set({ profile });
  writeJson("profile.json", profile);
}

/** Dziennik czarnej skrzynki: tylko dopisywanie. */
export function appendEvents(events: readonly Event[]): void {
  if (!events.length) return;
  const next = [...state.events, ...events];
  set({ events: next });
  writeJson("events.json", next);
}

export function updateSettings(patch: Partial<AppSettings>): void {
  const settings = { ...state.settings, ...patch };
  set({ settings });
  writeJson("settings.json", settings);
}

/** Przywraca profil startowy (np. przed demo). Dziennik zostaje — jest append-only. */
export function resetProfile(): void {
  setProfile(demoProfile);
}
