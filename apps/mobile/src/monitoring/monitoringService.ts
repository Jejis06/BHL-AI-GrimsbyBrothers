import { AppState, Platform } from "react-native";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import {
  createEvent,
  diffMinutes,
  escalationTexts,
  evaluateTriggers,
  getTodayPlan,
  haversineM,
  localDate,
  localTime,
  toLocalIso,
  type EscalationEffect,
  type LocationSample,
  type Profile,
} from "@kotwica/core";
import { appendEvents, getAppState, initStore } from "../store/appStore";
import { getEscalation, initEscalation, processEscalation } from "../decision/escalationService";
import { nowIso } from "../clock";
import { say } from "../tts";
import { getMonitoring, initMonitoringStore, pushSample, setMonitoring, type LocationSource } from "./locationStore";
import { cancelCheckInRetry, hideTaskCard, notifyAlarm, requestNotificationPermission, scheduleCheckInRetry, scheduleMorningCheckIn, showTaskCard } from "./notifications";

/**
 * Monitoring (SPEC §6, A3): kod wykrywa, LLM interpretuje.
 * Próbki lokalizacji (GPS w tle albo symulacja DEV) → evaluateTriggers z core (T1–T5)
 * → drabina (processEscalation; w tle bez LLM) → powiadomienie, gdy aplikacja nie jest na ekranie.
 */

export const LOCATION_TASK = "kotwica-location";
export const GEOFENCE_TASK = "kotwica-geofence";
/** iOS monitoruje maks. 20 regionów na aplikację. */
const MAX_REGIONS = 20;
/** Próbki do dziennika rzadko: co 5 min albo po 150 m (bateria + rozmiar dziennika). */
const LOG_EVERY_MIN = 3;
const LOG_EVERY_M = 100;

// ---------- zadania w tle (muszą być zdefiniowane w zasięgu globalnym, przed startem aplikacji) ----------

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  for (const loc of data.locations) await handleSample(toSample(loc), "gps");
});

TaskManager.defineTask<{ eventType: Location.LocationGeofencingEventType; region: Location.LocationRegion }>(
  GEOFENCE_TASK,
  async ({ data, error }) => {
    if (error || !data?.region) return;
    await ensureStores();
    const enter = data.eventType === Location.LocationGeofencingEventType.Enter;
    appendEvents([createEvent("location_sample", { lat: data.region.latitude, lng: data.region.longitude, geofence: data.region.identifier ?? "?", event: enter ? "enter" : "exit", channel: "mobile" }, { now: nowIso() })]);
    // świeża pozycja po przekroczeniu granicy (np. wyjście z domu w nocy → T4 od razu)
    const pos = await Location.getLastKnownPositionAsync().catch(() => null);
    if (pos) await handleSample(toSample(pos), "gps");
  },
);

function toSample(loc: Location.LocationObject): LocationSample {
  return {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    ...(loc.coords.accuracy != null ? { accuracyM: Math.round(loc.coords.accuracy) } : {}),
    ts: toLocalIso(new Date(loc.timestamp)),
  };
}

async function ensureStores(): Promise<void> {
  await initStore();
  await initEscalation();
  await initMonitoringStore();
}

// ---------- logika ----------

let lastLogged: LocationSample | null = null;

function maybeLogSample(s: LocationSample, source: LocationSource): void {
  const dueByTime = !lastLogged || Math.abs(diffMinutes(lastLogged.ts, s.ts)) >= LOG_EVERY_MIN;
  const dueByDist = !lastLogged || haversineM(lastLogged, s) >= LOG_EVERY_M;
  if (!dueByTime && !dueByDist) return;
  lastLogged = s;
  appendEvents([
    createEvent("location_sample", { lat: s.lat, lng: s.lng, ...(s.accuracyM != null ? { accuracyM: s.accuracyM } : {}), source, channel: "mobile" }, { now: s.ts }),
  ]);
}

/**
 * Zadanie „w toku”: zaplanowane z celem, którego termin jest za ≤60 min albo trwa (dueAt + czas + 30 min).
 * Core uznaje za aktywne tylko zadanie wskazane (activeTaskId) albo ze statusem "active".
 */
export function pickActiveTaskId(profile: Profile, now: string, current?: string | null): string | null {
  const ok = (id: string | null | undefined) => {
    const t = id ? profile.tasks.find((x) => x.id === id) : undefined;
    return !!t && t.status !== "done" && t.status !== "cancelled";
  };
  if (ok(current)) return current!;
  let best: { id: string; dist: number } | null = null;
  for (const t of profile.tasks) {
    if (t.status !== "planned" && t.status !== "active") continue;
    if (!t.placeId && t.lat === undefined) continue;
    const until = diffMinutes(now, t.dueAt); // >0: przed terminem
    const after = -until;
    if (until > 60 || after > (t.durationMin ?? 30) + 30) continue;
    const dist = Math.abs(until);
    if (!best || dist < best.dist) best = { id: t.id, dist };
  }
  return best?.id ?? null;
}

function patientText(effects: readonly EscalationEffect[]): string | null {
  for (const e of effects) if (e.type === "ask" || (e.type === "speak" && !e.loud)) return e.text;
  return null;
}

/** Obsługa jednej próbki lokalizacji (GPS albo symulacja). */
export async function handleSample(sample: LocationSample, source: LocationSource): Promise<void> {
  await ensureStores();
  const m = getMonitoring();
  if (source === "gps" && m.sim.route) return; // symulacja DEV ma pierwszeństwo przed GPS
  const now = source === "sim" ? sample.ts : nowIso();
  pushSample(sample, source, now);
  maybeLogSample(sample, source);
  await evaluateNow(now);
}

let evaluating = false;

/** Uruchamia wyzwalacze dla bieżącego stanu (próbka, upływ czasu, start aplikacji). */
export async function evaluateNow(now = nowIso()): Promise<void> {
  if (evaluating) return;
  evaluating = true;
  try {
    await ensureStores();
    const { profile } = getAppState();
    const esc = getEscalation();
    const m = getMonitoring();
    const foreground = AppState.currentState === "active";
    const activeTaskId = pickActiveTaskId(profile, now, esc.state.taskId ?? null);

    const firings = evaluateTriggers({
      profile,
      now,
      location: m.last,
      recentLocations: m.recent,
      activeTaskId,
      detour: esc.detour,
      snoozedUntil: esc.snoozedUntil,
      morningCheckIn: m.morningCheckIn,
    });

    for (const f of firings) {
      if (f.trigger === "T5_morning_checkin") {
        await openMorningCheckIn(now, foreground);
        continue;
      }
      const lvl = getEscalation().state.level;
      if (lvl === 2 && f.trigger === "T2_moving_away") {
        // dalsze oddalanie się na L2 → L3 (SPEC §6)
        await processEscalation({ type: "moving_away", now }, { foreground });
      } else if (lvl < Math.max(1, f.suggestedLevel)) {
        await processEscalation({ type: "trigger", firing: f, now }, { foreground });
      } else continue;
      break; // jedno przejście na próbkę — reszta przy następnej
    }

    // w tle nie działa timer drabiny — timeouty „brak odpowiedzi” sprawdzamy przy każdej próbce
    if (!foreground && getEscalation().state.level > 0) await processEscalation({ type: "tick", now }, { foreground });

    const after = getEscalation();
    if (!foreground && after.state.level > esc.state.level) {
      const text = patientText(after.effects);
      if (text) await notifyAlarm(text);
    }
    await refreshTaskCard(now);
  } finally {
    evaluating = false;
  }
}

/** T5: ekran porannego check-inu (na ekranie) albo powiadomienie; jedno ponowienie po 60 min. */
export async function openMorningCheckIn(now: string, foreground: boolean): Promise<void> {
  const { profile } = getAppState();
  const m = getMonitoring().morningCheckIn;
  const shownToday = m.shownAt && localDate(m.shownAt) === localDate(now);
  const text = escalationTexts(profile).morning;
  setMonitoring({ morningCheckIn: shownToday ? { ...m, retried: true } : { shownAt: now, answeredAt: null, retried: false } });
  appendEvents([
    createEvent("trigger_fired", { trigger: "T5_morning_checkin", reason: shownToday ? "ponowienie" : "poranny check-in", channel: "mobile" }, { now }),
    createEvent("prompt_shown", { text, channel: "mobile" }, { now }),
  ]);
  if (foreground) {
    setMonitoring({ checkInOpen: true });
    say(text);
  } else {
    await notifyAlarm(text);
  }
  if (!shownToday) await scheduleCheckInRetry(text).catch(() => undefined);
}

export async function markMorningAnswered(now = nowIso(), opts: { close?: boolean } = {}): Promise<void> {
  const m = getMonitoring().morningCheckIn;
  setMonitoring({ morningCheckIn: { ...m, shownAt: m.shownAt ?? now, answeredAt: now }, ...(opts.close === false ? {} : { checkInOpen: false }) });
  await cancelCheckInRetry();
}

// ---------- start / stop ----------

function regions(profile: Profile): Location.LocationRegion[] {
  const esc = getEscalation();
  const targetId = esc.detour?.placeId ?? profile.tasks.find((t) => t.id === pickActiveTaskId(profile, nowIso(), esc.state.taskId))?.placeId;
  const home = profile.places.filter((p) => p.kind === "home");
  const target = profile.places.filter((p) => p.id === targetId && p.kind !== "home");
  const rest = profile.places.filter((p) => p.kind !== "home" && p.id !== targetId);
  return [...home, ...target, ...rest].slice(0, MAX_REGIONS).map((p) => ({
    identifier: p.id,
    latitude: p.lat,
    longitude: p.lng,
    radius: Math.max(50, p.radiusM),
    notifyOnEnter: true,
    notifyOnExit: true,
  }));
}

/** Włącza monitoring: uprawnienia, lokalizacja w tle, geofence, codzienny check-in. */
export async function startMonitoring(): Promise<{ ok: boolean; message: string }> {
  await ensureStores();
  const { profile } = getAppState();
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) {
    setMonitoring({ permission: "denied", enabled: false });
    return { ok: false, message: "Brak zgody na lokalizację." };
  }
  const bg = await Location.requestBackgroundPermissionsAsync().catch(() => ({ granted: false }));
  await requestNotificationPermission().catch(() => false);
  const card = taskCardText(profile, nowIso());
  taskCard.last = card;

  if (bg.granted) {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, locationTaskOptions(card));
    await Location.startGeofencingAsync(GEOFENCE_TASK, regions(profile));
  } else {
    // tylko na pierwszym planie — wyzwalacze działają, gdy aplikacja jest otwarta
    startForegroundWatch();
  }
  await scheduleMorningCheckIn(profile.preferences.morningCheckInTime, escalationTexts(profile).morning).catch(() => undefined);
  setMonitoring({ enabled: true, permission: bg.granted ? "background" : "foreground" });
  if (Platform.OS !== "android" || !bg.granted) await showTaskCard(card).catch(() => undefined);
  return { ok: true, message: bg.granted ? "Monitoring włączony (także w tle)." : "Monitoring włączony tylko przy otwartej aplikacji." };
}

function locationTaskOptions(cardText: string): Location.LocationTaskOptions {
  return {
    accuracy: Location.Accuracy.Balanced,
    distanceInterval: 25,
    deferredUpdatesInterval: 60_000,
    showsBackgroundLocationIndicator: true,
    pausesUpdatesAutomatically: false,
    activityType: Location.LocationActivityType.Fitness,
    // Android: usługa pierwszoplanowa ze stałym powiadomieniem = „stała karta bieżącego zadania”.
    foregroundService: { notificationTitle: "Kotwica", notificationBody: cardText, killServiceOnDestroy: false },
  };
}

// ---------- stała karta bieżącego zadania ----------

/** Ostatnio pokazana treść karty — powiadomienie odświeżamy tylko po zmianie. */
const taskCard: { last: string | null } = { last: null };

/** Treść karty: objazd → zadanie w toku → następne dziś → spokojny komunikat. Tylko dane z profilu. */
export function taskCardText(profile: Profile, now: string): string {
  const esc = getEscalation();
  if (esc.detour) return `Teraz: ${esc.detour.label ?? esc.detour.address ?? "zmiana planu"}`;
  const active = profile.tasks.find((t) => t.id === pickActiveTaskId(profile, now, esc.state.taskId ?? null));
  if (active) {
    const place = active.placeId ? profile.places.find((p) => p.id === active.placeId) : undefined;
    return `Teraz: ${active.title}${place ? `, ${place.name}` : ""} (${localTime(active.dueAt)})`;
  }
  const hm = localTime(now);
  const next = getTodayPlan({ profile, context: { now } }).data.items.find((i) => i.time >= hm && i.status !== "done");
  if (next) return `Dziś o ${next.time}: ${next.title}${next.placeName ? `, ${next.placeName}` : ""}`;
  return "Jestem obok. Dotknij, aby otworzyć.";
}

/** Aktualizuje kartę (iOS: powiadomienie; Android: powiadomienie usługi lokalizacji albo stałe powiadomienie). */
export async function refreshTaskCard(now = nowIso()): Promise<void> {
  const m = getMonitoring();
  if (!m.enabled) return;
  const text = taskCardText(getAppState().profile, now);
  if (text === taskCard.last) return;
  taskCard.last = text;
  if (Platform.OS === "android" && m.permission === "background" && (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false))) {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, locationTaskOptions(text)).catch(() => undefined);
    return;
  }
  await showTaskCard(text).catch(() => undefined);
}

let watch: Location.LocationSubscription | null = null;

function startForegroundWatch(): void {
  if (watch) return;
  void Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 25 }, (loc) => void handleSample(toSample(loc), "gps")).then(
    (w) => {
      watch = w;
    },
  );
}

export async function stopMonitoring(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false)) await Location.stopGeofencingAsync(GEOFENCE_TASK);
  watch?.remove();
  watch = null;
  setMonitoring({ enabled: false });
  taskCard.last = null;
  await hideTaskCard();
}

/** Wznowienie po restarcie aplikacji, jeśli monitoring był włączony. */
export async function resumeMonitoring(): Promise<void> {
  await ensureStores();
  if (!getMonitoring().enabled) return;
  const perm = await Location.getForegroundPermissionsAsync();
  if (!perm.granted) return;
  const bg = await Location.getBackgroundPermissionsAsync();
  if (!bg.granted) startForegroundWatch();
  setMonitoring({ permission: bg.granted ? "background" : "foreground" });
}
