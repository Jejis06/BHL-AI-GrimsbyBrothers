import type { Detour, LocationSample, Place, Profile, Task } from "../schema";
import type { EscalationLevel } from "../escalation";
import { haversineM, isInside, type LatLng } from "../geo";
import { diffMinutes, isWithinWindow, localDate, localTime, minutesOfDay } from "../time";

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

/** Szum GPS: zmiana odległości mniejsza niż to nie liczy się jako „zbliżanie”. */
export const GPS_JITTER_M = 25;
/** Minimalny przyrost odległości do celu, żeby uznać, że pacjent się oddala (T2). */
export const MOVING_AWAY_MIN_GAIN_M = 80;
/** T3: spóźnienia starsze niż lateMin + to okno ignorujemy (nieaktualne). */
export const LATE_WINDOW_MIN = 180;
/** T5: check-in pokazujemy najpóźniej tyle minut po morningCheckInTime. */
export const CHECKIN_WINDOW_MIN = 180;
/** T5: ponowienie po tylu minutach bez reakcji. */
export const CHECKIN_RETRY_MIN = 60;

// ---------- pomocnicze ----------

/** Próbki rosnąco po czasie, z bieżącą lokalizacją na końcu (bez duplikatów ts). */
function samples(input: TriggerInput): LocationSample[] {
  const all = [...input.recentLocations];
  if (input.location && !all.some((s) => s.ts === input.location!.ts)) all.push(input.location);
  return all.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

function insideAnyPlace(places: readonly Place[], s: LatLng): Place | undefined {
  return places.find((p) => isInside(p, s.lat, s.lng));
}

/** Objazd aktywny, jeśli jest i nie minął jego termin. */
export function isDetourActive(detour: Detour | null | undefined, now: string): detour is Detour {
  if (!detour) return false;
  return !detour.until || diffMinutes(now, detour.until) > 0;
}

/** Aktywne zadanie: z activeTaskId, a jeśli brak — pierwsze ze statusem "active". */
export function activeTaskOf(input: Pick<TriggerInput, "profile" | "activeTaskId">): Task | undefined {
  const { profile, activeTaskId } = input;
  const byId = activeTaskId ? profile.tasks.find((t) => t.id === activeTaskId) : undefined;
  if (byId && byId.status !== "done" && byId.status !== "cancelled") return byId;
  return profile.tasks.find((t) => t.status === "active");
}

interface Target {
  coords: LatLng;
  radiusM: number;
  placeId?: string;
  taskId?: string;
}

function taskTarget(profile: Profile, t: Task): Target | null {
  const pl = t.placeId ? profile.places.find((p) => p.id === t.placeId) : undefined;
  if (pl) return { coords: pl, radiusM: pl.radiusM, placeId: pl.id, taskId: t.id };
  if (t.lat !== undefined && t.lng !== undefined) return { coords: { lat: t.lat, lng: t.lng }, radiusM: 50, taskId: t.id };
  return null;
}

/** Bieżący cel: objazd ma pierwszeństwo przed aktywnym zadaniem. */
export function currentTarget(input: TriggerInput): Target | null {
  const { profile } = input;
  if (isDetourActive(input.detour, input.now)) {
    const d = input.detour;
    const pl = d.placeId ? profile.places.find((p) => p.id === d.placeId) : undefined;
    if (pl) return { coords: pl, radiusM: pl.radiusM, placeId: pl.id };
    if (d.lat !== undefined && d.lng !== undefined) return { coords: { lat: d.lat, lng: d.lng }, radiusM: 50 };
    return null;
  }
  const t = activeTaskOf(input);
  return t ? taskTarget(profile, t) : null;
}

const fire = (input: TriggerInput, trigger: TriggerId, reason: string, extra: Partial<TriggerFiring> = {}): TriggerFiring => ({
  trigger,
  firedAt: input.now,
  reason,
  suggestedLevel: 1,
  ...extra,
});

// ---------- wyzwalacze ----------

/** T1: poza wszystkimi places > unknownPlaceMin i brak aktywnego zadania/objazdu. */
export function checkUnknownPlace(input: TriggerInput): TriggerFiring | null {
  const { profile, now } = input;
  if (!input.location) return null;
  if (activeTaskOf(input) || isDetourActive(input.detour, now)) return null;
  const all = samples(input);
  const last = all[all.length - 1];
  if (!last || insideAnyPlace(profile.places, last)) return null;
  // początek ciągłej serii próbek poza znanymi miejscami
  let since = last.ts;
  for (let i = all.length - 1; i >= 0; i--) {
    const s = all[i]!;
    if (insideAnyPlace(profile.places, s)) break;
    since = s.ts;
  }
  const outsideMin = diffMinutes(since, now);
  const limit = profile.preferences.thresholds.unknownPlaceMin;
  if (outsideMin < limit) return null;
  return fire(input, "T1_unknown_place", `poza znanymi miejscami od ${Math.round(outsideMin)} min`);
}

/** T2: aktywne zadanie (lub objazd), a odległość do celu rośnie od movingAwayMin. */
export function checkMovingAway(input: TriggerInput): TriggerFiring | null {
  const target = currentTarget(input);
  if (!target || !input.location) return null;
  const all = samples(input).map((s) => ({ ts: s.ts, d: haversineM(target.coords, s) }));
  const last = all[all.length - 1];
  if (!last || last.d <= target.radiusM) return null;
  // cofamy się, dopóki odległość (z tolerancją na szum) nie maleje w czasie
  let start = all.length - 1;
  while (start > 0 && all[start - 1]!.d <= all[start]!.d + GPS_JITTER_M) start--;
  const first = all[start]!;
  const minutes = diffMinutes(first.ts, input.now);
  const gain = last.d - first.d;
  const limit = input.profile.preferences.thresholds.movingAwayMin;
  if (minutes < limit || gain < MOVING_AWAY_MIN_GAIN_M) return null;
  return fire(input, "T2_moving_away", `oddala się od celu od ${Math.round(minutes)} min (+${Math.round(gain)} m)`, {
    ...(target.placeId ? { placeId: target.placeId } : {}),
    ...(target.taskId ? { taskId: target.taskId } : {}),
  });
}

/** T3: dueAt + lateMin minęło, pacjenta nie ma w promieniu celu. Bez lokalizacji — nie wiemy, więc nie alarmujemy. */
export function checkLate(input: TriggerInput): TriggerFiring | null {
  const { profile, now, location } = input;
  if (!location) return null;
  const lateMin = profile.preferences.thresholds.lateMin;
  let best: { task: Task; target: Target; late: number } | null = null;
  for (const t of profile.tasks) {
    if (t.status !== "planned" && t.status !== "active") continue;
    const late = diffMinutes(t.dueAt, now);
    if (late < lateMin || late > lateMin + LATE_WINDOW_MIN) continue;
    const target = taskTarget(profile, t);
    if (!target || haversineM(target.coords, location) <= target.radiusM) continue;
    if (!best || late < best.late) best = { task: t, target, late };
  }
  if (!best) return null;
  return fire(input, "T3_late", `spóźnienie ${Math.round(best.late)} min: ${best.task.title}`, {
    taskId: best.task.id,
    ...(best.target.placeId ? { placeId: best.target.placeId } : {}),
  });
}

/** T4: wyjście z geofence domu w godzinach nightStart–nightEnd. */
export function checkNight(input: TriggerInput): TriggerFiring | null {
  const { profile, now, location } = input;
  if (!location) return null;
  const { nightStart, nightEnd } = profile.preferences;
  if (!isWithinWindow(localTime(now), nightStart, nightEnd)) return null;
  const home = profile.places.find((p) => p.kind === "home");
  if (!home || isInside(home, location.lat, location.lng)) return null;
  // objazd zaakceptowany w nocy (np. nocleg u córki) wycisza T4
  if (isDetourActive(input.detour, now)) return null;
  const dist = Math.round(haversineM(home, location));
  return fire(input, "T4_night", `poza domem w nocy (${localTime(now)}), ${dist} m od domu`, {
    placeId: home.id,
    suggestedLevel: dist > 500 ? 2 : 1,
  });
}

/** T5: o morningCheckInTime; brak reakcji → jedno ponowienie po 60 min, potem cisza. */
export function checkMorningCheckIn(input: TriggerInput): TriggerFiring | null {
  const { profile, now } = input;
  const st = input.morningCheckIn ?? null;
  const today = localDate(now);
  const sinceCheckIn = minutesOfDay(localTime(now)) - minutesOfDay(profile.preferences.morningCheckInTime);
  const shownToday = st?.shownAt && localDate(st.shownAt) === today ? st.shownAt : null;
  const answeredToday = st?.answeredAt && localDate(st.answeredAt) === today;
  if (answeredToday) return null;
  if (!shownToday) {
    if (sinceCheckIn < 0 || sinceCheckIn > CHECKIN_WINDOW_MIN) return null;
    return { trigger: "T5_morning_checkin", firedAt: now, reason: "poranny check-in", suggestedLevel: 0 };
  }
  if (st?.retried) return null;
  if (diffMinutes(shownToday, now) < CHECKIN_RETRY_MIN) return null;
  return { trigger: "T5_morning_checkin", firedAt: now, reason: "poranny check-in — ponowienie (brak reakcji)", suggestedLevel: 0 };
}

/**
 * Uruchamia T1–T5. Gdy monitoring jest wyciszony (snoozedUntil w przyszłości), T1–T4 milczą;
 * T5 (check-in) działa zawsze. Kolejność wyniku: od najpoważniejszego (T4, T2, T3, T1, T5).
 */
export function evaluateTriggers(input: TriggerInput): TriggerFiring[] {
  const snoozed = !!input.snoozedUntil && diffMinutes(input.now, input.snoozedUntil) > 0;
  const out: TriggerFiring[] = [];
  if (!snoozed) {
    for (const check of [checkNight, checkMovingAway, checkLate, checkUnknownPlace]) {
      const f = check(input);
      if (f) out.push(f);
    }
  }
  const t5 = checkMorningCheckIn(input);
  if (t5) out.push(t5);
  return out;
}
