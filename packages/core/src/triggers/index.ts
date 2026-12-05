import type { Detour, LocationSample, Profile } from "../schema";
import type { EscalationLevel } from "../escalation";
import { NotImplementedError } from "../errors";

export type TriggerId =
  | "T1_unknown_place"
  | "T2_moving_away"
  | "T3_late"
  | "T4_night"
  | "T5_morning_checkin";

export interface MorningCheckInState {
  /** Kiedy pokazano check-in dziś (ISO) lub null. */
  shownAt: string | null;
  answeredAt: string | null;
  /** Czy już wykonano jedno ponowienie (po 60 min). */
  retried: boolean;
}

export interface TriggerInput {
  profile: Profile;
  /** Teraz, ISO z lokalnym offsetem. */
  now: string;
  location: LocationSample | null;
  /** Ostatnie próbki lokalizacji (rosnąco po czasie), do T1/T2. */
  recentLocations: LocationSample[];
  activeTaskId?: string | null;
  detour?: Detour | null;
  snoozedUntil?: string | null;
  morningCheckIn?: MorningCheckInState | null;
}

export interface TriggerFiring {
  trigger: TriggerId;
  firedAt: string;
  /** Krótki powód do dziennika, np. "poza znanymi miejscami od 17 min". */
  reason: string;
  placeId?: string;
  taskId?: string;
  /** Sugerowany poziom startowy drabiny (zwykle 1). */
  suggestedLevel: EscalationLevel;
}

const ni = (what: string): never => {
  throw new NotImplementedError(what, "B2");
};

/** TODO(B2) T1: poza wszystkimi places > unknownPlaceMin i brak aktywnego zadania/objazdu. */
export function checkUnknownPlace(input: TriggerInput): TriggerFiring | null {
  void input;
  return ni("checkUnknownPlace");
}

/** TODO(B2) T2: aktywne zadanie, a odległość do celu rośnie od movingAwayMin. */
export function checkMovingAway(input: TriggerInput): TriggerFiring | null {
  void input;
  return ni("checkMovingAway");
}

/** TODO(B2) T3: dueAt + lateMin minęło, pacjenta nie ma w promieniu celu. */
export function checkLate(input: TriggerInput): TriggerFiring | null {
  void input;
  return ni("checkLate");
}

/** TODO(B2) T4: wyjście z geofence domu w godzinach nightStart–nightEnd. */
export function checkNight(input: TriggerInput): TriggerFiring | null {
  void input;
  return ni("checkNight");
}

/** TODO(B2) T5: o morningCheckInTime; brak reakcji → jedno ponowienie po 60 min, potem cisza. */
export function checkMorningCheckIn(input: TriggerInput): TriggerFiring | null {
  void input;
  return ni("checkMorningCheckIn");
}

/** TODO(B2): uruchamia T1–T5 z uwzględnieniem snoozedUntil; zwraca wszystkie odpalone. */
export function evaluateTriggers(input: TriggerInput): TriggerFiring[] {
  void input;
  return ni("evaluateTriggers");
}
