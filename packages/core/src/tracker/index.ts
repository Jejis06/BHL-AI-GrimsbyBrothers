/**
 * Tropiciel (agent na laptopie opiekuna): „Gdzie może być tata?” w blackoucie, bez lokalizacji na żywo.
 *
 * Ranking liczy KOD (deterministycznie, ze źródłami) z: planu dnia (zadania), nawyków (dzień + godzina),
 * statystyk wykrytych miejsc, ostatniej znanej pozycji i czasu od niej (zasięg pieszo).
 * Model językowy dostaje gotowy ranking i pisze tylko krótki brief dla osoby, która wychodzi szukać.
 */
import type { LocationSample, Profile } from "../schema";
import { formatDistancePl, haversineM, type LatLng } from "../geo";
import { diffMinutes, isoDayOfWeek, localDate, localTime, minutesOfDay } from "../time";
import { plPlural } from "../text";
import type { LearnedPlace } from "../places";
import { SENIOR_WALK_M_PER_MIN } from "../navigator";

export interface LikelyLocation {
  id: string;
  label: string;
  lat: number;
  lng: number;
  placeId?: string;
  /** Prawdopodobieństwo względne 0–1 (suma po liście = 1). */
  probability: number;
  reasons: string[];
  source: string[];
  /** Odległość od ostatniej znanej pozycji. */
  distanceFromLastM?: number;
}

export interface TrackerInput {
  profile: Profile;
  now: string;
  /** Ostatnia znana pozycja z synchronizacji (np. wczoraj wieczorem albo rano przed wyjściem). */
  lastKnown?: LocationSample | null;
  learned?: readonly LearnedPlace[];
  /** Ile pozycji zwrócić. */
  limit?: number;
}

/** „dziś 9:12”, „wczoraj 22:00”, „3.12 18:40”. */
export function lastKnownLabel(ts: string, now: string): string {
  const d = localDate(ts);
  const today = localDate(now);
  const y = new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const day = d === today ? "dziś" : d === y ? "wczoraj" : `${Number(d.slice(8, 10))}.${d.slice(5, 7)}`;
  return `${day} ${localTime(ts)}`;
}

/** Ranking miejsc do sprawdzenia, od najbardziej prawdopodobnego. */
export function rankLikelyLocations(input: TrackerInput): LikelyLocation[] {
  const { profile, now, lastKnown } = input;
  const learned = input.learned ?? [];
  const today = localDate(now);
  const dow = isoDayOfWeek(today);
  const nowMin = minutesOfDay(localTime(now));
  const sinceLast = lastKnown ? Math.max(0, diffMinutes(lastKnown.ts, now)) : null;
  // zasięg pieszo od ostatniej pozycji (z zapasem) — dalej mógł dojść tylko komunikacją
  const reachM = sinceLast !== null ? Math.max(500, sinceLast * SENIOR_WALK_M_PER_MIN * 1.2) : Infinity;

  type Cand = { id: string; label: string; p: LatLng; placeId?: string; score: number; reasons: string[]; source: string[] };
  const cands = new Map<string, Cand>();
  const get = (id: string, label: string, p: LatLng, placeId?: string): Cand => {
    let c = cands.get(id);
    if (!c) {
      c = { id, label, p, score: 0, reasons: [], source: [], ...(placeId ? { placeId } : {}) };
      cands.set(id, c);
    }
    return c;
  };

  for (const pl of profile.places) {
    const c = get(pl.id, pl.name, pl, pl.id);
    c.source.push(`profile.places[${pl.id}]`);
    if (pl.kind === "home") {
      c.score += 0.1;
      c.reasons.push("mógł już wrócić do domu");
    }
  }
  for (const t of profile.tasks) {
    if (localDate(t.dueAt) !== today || t.status === "done" || t.status === "cancelled" || !t.placeId) continue;
    const pl = profile.places.find((p) => p.id === t.placeId);
    if (!pl) continue;
    const delta = minutesOfDay(localTime(t.dueAt)) - nowMin;
    if (delta < -180 || delta > 120) continue;
    const c = get(pl.id, pl.name, pl, pl.id);
    // najbliżej w czasie = najbardziej prawdopodobne; trwające zadanie (już się zaczęło) najwyżej
    const inProgress = delta <= 0 && -delta <= (t.durationMin ?? 30) + 30;
    c.score += Math.max(0.15, (inProgress ? 0.65 : 0.55) - 0.003 * Math.abs(delta));
    c.reasons.push(`zadanie „${t.title}” o ${localTime(t.dueAt)}`);
    c.source.push(`profile.tasks[${t.id}]`);
  }
  for (const r of profile.routines) {
    if (!r.daysOfWeek.includes(dow) || !r.placeId) continue;
    const pl = profile.places.find((p) => p.id === r.placeId);
    if (!pl) continue;
    const start = minutesOfDay(r.time);
    const end = start + (r.durationMin ?? 60);
    if (nowMin < start - 60 || nowMin > end + 60) continue;
    const c = get(pl.id, pl.name, pl, pl.id);
    c.score += nowMin >= start && nowMin <= end ? 0.4 : 0.25;
    c.reasons.push(`nawyk „${r.title}” (${r.time})`);
    c.source.push(`profile.routines[${r.id}]`);
  }
  for (const l of learned) {
    const hourVisits = (l.hours[Math.floor(nowMin / 60)] ?? 0) + (l.hours[Math.floor(nowMin / 60) - 1] ?? 0);
    const dayVisits = l.days[dow] ?? 0;
    if (hourVisits + dayVisits === 0) continue;
    const pl = l.matchedPlaceId ? profile.places.find((p) => p.id === l.matchedPlaceId) : undefined;
    // dom: pacjent spędza tam większość czasu, ale skoro go szukamy, to go tam nie ma — bez bonusu z historii
    if (pl?.kind === "home") continue;
    const c = pl ? get(pl.id, pl.name, pl, pl.id) : get(l.id, `Częste miejsce (${plPlural(l.visits, "wizyta", "wizyty", "wizyt")})`, l);
    const s = Math.min(0.35, 0.05 * hourVisits + 0.03 * dayVisits);
    c.score += s;
    c.reasons.push(`bywa tu o tej porze (${hourVisits}× w historii, ${dayVisits}× w ten dzień tygodnia)`);
    c.source.push(`places.learned[${l.id}]`);
  }
  if (lastKnown) {
    const when = lastKnownLabel(lastKnown.ts, now);
    // ostatnia pozycja w znanym miejscu (np. wczoraj wieczorem w domu) — dopisujemy do tego miejsca, bez osobnej pinezki
    const at = profile.places.find((p) => haversineM(p, lastKnown) <= p.radiusM + 30);
    const c = at ? get(at.id, at.name, at, at.id) : get("last_known", `Ostatnia znana pozycja (${when})`, lastKnown);
    c.score += sinceLast !== null && sinceLast < 30 ? 0.4 : at ? 0.05 : 0.15;
    c.reasons.push(`ostatnia próbka GPS: ${when}`);
    c.source.push("sync.lastLocation");
  }

  const out: LikelyLocation[] = [];
  for (const c of cands.values()) {
    if (c.score <= 0) continue;
    let score = c.score;
    let distanceFromLastM: number | undefined;
    if (lastKnown) {
      distanceFromLastM = Math.round(haversineM(lastKnown, c.p));
      if (distanceFromLastM > reachM) {
        score *= 0.3;
        c.reasons.push(`daleko od ostatniej pozycji (${formatDistancePl(distanceFromLastM)})`);
      } else if (c.id !== "last_known") {
        score += 0.15 * Math.max(0, 1 - distanceFromLastM / 2000);
      }
    }
    out.push({
      id: c.id,
      label: c.label,
      lat: c.p.lat,
      lng: c.p.lng,
      probability: score,
      reasons: c.reasons,
      source: [...new Set(c.source)],
      ...(c.placeId ? { placeId: c.placeId } : {}),
      ...(distanceFromLastM !== undefined ? { distanceFromLastM } : {}),
    });
  }
  const total = out.reduce((n, x) => n + x.probability, 0) || 1;
  return out
    .map((x) => ({ ...x, probability: Math.round((x.probability / total) * 100) / 100 }))
    .sort((a, b) => b.probability - a.probability)
    .slice(0, input.limit ?? 5);
}

/** Prompt dla lokalnego modelu: brief z gotowego rankingu (model nie liczy, tylko formułuje). */
export function searchBriefPrompt(profile: Profile, ranked: readonly LikelyLocation[], now: string): string {
  const lines = ranked.map((r, i) => `${i + 1}. ${r.label} — ${Math.round(r.probability * 100)}%: ${r.reasons.join("; ")} [${r.source.join(", ")}]`);
  return `Jesteś asystentem opiekunki osoby z chorobą Alzheimera. Jest ${localTime(now)}, brak sieci. ${profile.identity.firstName} ${profile.identity.lastName} nie wrócił do domu.
Na podstawie WYŁĄCZNIE poniższego rankingu (policzonego przez program) napisz krótki plan poszukiwań: 3–5 zdań, od którego miejsca zacząć i dlaczego. Nie dodawaj miejsc spoza listy. Podawaj źródła w nawiasach kwadratowych.
${lines.join("\n")}`;
}
