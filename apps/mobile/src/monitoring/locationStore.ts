import { useSyncExternalStore } from "react";
import type { LocationSample, MorningCheckInState } from "@kotwica/core";
import { readJson, writeJson } from "../store/appStore";

/**
 * Stan monitoringu: ostatnia lokalizacja, krótka historia próbek (do T1/T2), stan porannego check-inu
 * i symulacji DEV. Bez zależności od escalationService (żeby uniknąć cykli importów).
 */

export type LocationSource = "gps" | "sim";

export interface MonitoringState {
  ready: boolean;
  /** Czy monitoring (uprawnienia + zadania w tle) jest włączony. */
  enabled: boolean;
  permission: "unknown" | "denied" | "foreground" | "background";
  last: LocationSample | null;
  source: LocationSource;
  /** Próbki z ostatnich ~40 min (rosnąco), do T1/T2. */
  recent: LocationSample[];
  morningCheckIn: MorningCheckInState;
  /** Ekran porannego check-inu do pokazania (z wyzwalacza T5 albo powiadomienia). */
  checkInOpen: boolean;
  /** Symulacja trasy DEV. */
  sim: { route: string | null; index: number; total: number; running: boolean };
}

const FILE = "monitoring.json";
const RECENT_MIN = 40;

let st: MonitoringState = {
  ready: false,
  enabled: false,
  permission: "unknown",
  last: null,
  source: "gps",
  recent: [],
  morningCheckIn: { shownAt: null, answeredAt: null, retried: false },
  checkInOpen: false,
  sim: { route: null, index: 0, total: 0, running: false },
};
const listeners = new Set<() => void>();

export function setMonitoring(patch: Partial<MonitoringState>): void {
  st = { ...st, ...patch };
  listeners.forEach((l) => l());
  if ("morningCheckIn" in patch || "enabled" in patch) writeJson(FILE, { morningCheckIn: st.morningCheckIn, enabled: st.enabled });
}

export function getMonitoring(): MonitoringState {
  return st;
}

export function useMonitoring(): MonitoringState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => st,
  );
}

export async function initMonitoringStore(): Promise<void> {
  if (st.ready) return;
  const raw = (await readJson(FILE)) as Partial<MonitoringState> | undefined;
  setMonitoring({
    ready: true,
    ...(raw?.morningCheckIn ? { morningCheckIn: raw.morningCheckIn } : {}),
    ...(typeof raw?.enabled === "boolean" ? { enabled: raw.enabled } : {}),
  });
}

/** Dodaje próbkę; zwraca historię do wyzwalaczy. Stare próbki (względem `now`) odpadają. */
export function pushSample(sample: LocationSample, source: LocationSource, now: string): LocationSample[] {
  const cutoff = Date.parse(now) - RECENT_MIN * 60_000;
  // przy symulacji zegar może „cofnąć się” względem starych próbek GPS — wtedy zaczynamy od nowa
  const base = st.source === source ? st.recent : [];
  const recent = [...base.filter((s) => Date.parse(s.ts) >= cutoff && Date.parse(s.ts) < Date.parse(sample.ts)), sample];
  setMonitoring({ last: sample, recent, source });
  return recent;
}

export function getLastLocation(): LocationSample | null {
  return st.last;
}
