/**
 * Wykrywanie często odwiedzanych miejsc z historii lokalizacji (dla opiekuna i Tropiciela).
 *
 * 1. Postoje (stay points): kolejne próbki w promieniu `stayRadiusM` przez co najmniej `minStayMin`.
 * 2. Grupowanie postojów w miejsca (łączenie centroidów bliżej niż `mergeM`).
 * 3. Statystyki: liczba wizyt, łączny czas, rozkład godzin i dni tygodnia.
 * 4. Dopasowanie do miejsc z profilu; nowe trafiają do opiekuna do zatwierdzenia (confirmed: false).
 * Czyste funkcje, bez I/O — działa na telefonie i u opiekuna.
 */
import type { LocationSample, Place, Profile } from "../schema";
import { haversineM, type LatLng } from "../geo";
import { diffMinutes, isoDayOfWeek, localDate } from "../time";
import { plPlural } from "../text";

export interface StayPoint {
  lat: number;
  lng: number;
  start: string;
  end: string;
  minutes: number;
}

export interface LearnedPlace {
  id: string;
  lat: number;
  lng: number;
  radiusM: number;
  visits: number;
  totalMinutes: number;
  /** Liczba wizyt rozpoczętych w danej godzinie (0–23). */
  hours: number[];
  /** Liczba wizyt w dni tygodnia ISO (indeks 1–7; 0 nieużywany). */
  days: number[];
  firstSeen: string;
  lastSeen: string;
  /** Miejsce z profilu, któremu odpowiada (jeśli jest). */
  matchedPlaceId?: string;
}

export interface LearnOptions {
  stayRadiusM?: number;
  minStayMin?: number;
  mergeM?: number;
  /** Minimalna liczba wizyt, żeby uznać miejsce za „częste”. */
  minVisits?: number;
}

function centroid(points: readonly LatLng[]): LatLng {
  const n = points.length || 1;
  return { lat: points.reduce((s, p) => s + p.lat, 0) / n, lng: points.reduce((s, p) => s + p.lng, 0) / n };
}

/** Wykrywa postoje w ciągu próbek (posortowanych lub nie). */
export function detectStays(samples: readonly LocationSample[], opts: LearnOptions = {}): StayPoint[] {
  const radius = opts.stayRadiusM ?? 60;
  const minStay = opts.minStayMin ?? 10;
  const xs = [...samples].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const stays: StayPoint[] = [];
  let i = 0;
  while (i < xs.length) {
    let j = i + 1;
    const group: LocationSample[] = [xs[i]!];
    while (j < xs.length) {
      const c = centroid(group);
      if (haversineM(c, xs[j]!) > radius) break;
      // przerwa w danych > 60 min kończy postój (telefon wyłączony)
      if (diffMinutes(xs[j - 1]!.ts, xs[j]!.ts) > 60) break;
      group.push(xs[j]!);
      j++;
    }
    const minutes = diffMinutes(group[0]!.ts, group[group.length - 1]!.ts);
    if (minutes >= minStay) {
      const c = centroid(group);
      stays.push({ lat: c.lat, lng: c.lng, start: group[0]!.ts, end: group[group.length - 1]!.ts, minutes });
      i = j;
    } else i++;
  }
  return stays;
}

/** Postoje → miejsca z statystykami. */
export function learnPlaces(samples: readonly LocationSample[], profile?: Profile, opts: LearnOptions = {}): LearnedPlace[] {
  const mergeM = opts.mergeM ?? 80;
  const minVisits = opts.minVisits ?? 2;
  const stays = detectStays(samples, opts);
  const clusters: { stays: StayPoint[]; c: LatLng }[] = [];
  for (const s of stays) {
    const hit = clusters.find((cl) => haversineM(cl.c, s) <= mergeM);
    if (hit) {
      hit.stays.push(s);
      hit.c = centroid(hit.stays);
    } else clusters.push({ stays: [s], c: { lat: s.lat, lng: s.lng } });
  }
  return clusters
    .filter((cl) => cl.stays.length >= minVisits)
    .map((cl, idx) => {
      const hours = new Array<number>(24).fill(0);
      const days = new Array<number>(8).fill(0);
      for (const s of cl.stays) {
        hours[Number(s.start.slice(11, 13))]! += 1;
        days[isoDayOfWeek(localDate(s.start))]! += 1;
      }
      const radiusM = Math.max(40, Math.min(150, Math.round(Math.max(...cl.stays.map((s) => haversineM(cl.c, s))) + 30)));
      const sorted = cl.stays.map((s) => s.start).sort();
      const matched = profile?.places.find((p) => haversineM(p, cl.c) <= p.radiusM + 40);
      return {
        id: `lp_${idx + 1}`,
        lat: Number(cl.c.lat.toFixed(6)),
        lng: Number(cl.c.lng.toFixed(6)),
        radiusM,
        visits: cl.stays.length,
        totalMinutes: Math.round(cl.stays.reduce((n, s) => n + s.minutes, 0)),
        hours,
        days,
        firstSeen: sorted[0]!,
        lastSeen: sorted[sorted.length - 1]!,
        ...(matched ? { matchedPlaceId: matched.id } : {}),
      };
    })
    .sort((a, b) => b.totalMinutes - a.totalMinutes);
}

/** Nowe (niedopasowane) miejsca jako propozycje do zatwierdzenia przez opiekuna. */
export function suggestPlaces(learned: readonly LearnedPlace[]): Place[] {
  return learned
    .filter((l) => !l.matchedPlaceId)
    .map((l) => ({
      id: l.id,
      name: `Częste miejsce (${plPlural(l.visits, "wizyta", "wizyty", "wizyt")})`,
      kind: "other" as const,
      address: "",
      lat: l.lat,
      lng: l.lng,
      radiusM: l.radiusM,
      description: "Wykryte z historii lokalizacji — do nazwania przez opiekuna.",
      source: "learned" as const,
      confirmed: false,
    }));
}
