import type { Place } from "../schema";

export interface LatLng {
  lat: number;
  lng: number;
}

export const EARTH_RADIUS_M = 6371008.8;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** Odległość po kole wielkim w metrach. */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Azymut początkowy od `from` do `to`, 0–360°, 0 = północ. */
export function bearingDeg(from: LatLng, to: LatLng): number {
  const φ1 = toRad(from.lat);
  const φ2 = toRad(to.lat);
  const Δλ = toRad(to.lng - from.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export type CompassCode = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";
const COMPASS: CompassCode[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export const DIRECTIONS_PL: Record<CompassCode, string> = {
  N: "północ",
  NE: "północny wschód",
  E: "wschód",
  SE: "południowy wschód",
  S: "południe",
  SW: "południowy zachód",
  W: "zachód",
  NW: "północny zachód",
};

export function bearingToCompass(deg: number): CompassCode {
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS[Math.round(norm / 45) % 8] as CompassCode;
}

/** Azymut → kierunek po polsku ("północny wschód"). */
export function bearingToDirectionPl(deg: number): string {
  return DIRECTIONS_PL[bearingToCompass(deg)];
}

/** Czy punkt jest w promieniu miejsca (geofence kołowy). */
export function isInside(place: Pick<Place, "lat" | "lng" | "radiusM">, lat: number, lng: number): boolean {
  return haversineM(place, { lat, lng }) <= place.radiusM;
}

export interface NearestPlace {
  place: Place;
  distanceM: number;
  inside: boolean;
}

export function nearestPlace(places: readonly Place[], point: LatLng): NearestPlace | null {
  let best: NearestPlace | null = null;
  for (const place of places) {
    const distanceM = haversineM(place, point);
    if (!best || distanceM < best.distanceM) best = { place, distanceM, inside: distanceM <= place.radiusM };
  }
  return best;
}

export interface Navigation {
  distanceM: number;
  bearingDeg: number;
  compass: CompassCode;
  direction: string;
}

export function navigation(from: LatLng, to: LatLng): Navigation {
  const b = bearingDeg(from, to);
  return {
    distanceM: Math.round(haversineM(from, to)),
    bearingDeg: Math.round(b),
    compass: bearingToCompass(b),
    direction: bearingToDirectionPl(b),
  };
}

/** Odległość do odczytu na głos: "około 340 metrów", "około 1,2 km". */
export function formatDistancePl(m: number): string {
  // 995 m zaokrągla się do 1000 — wtedy już kilometry („około 1,0 km”, nie „około 1000 metrów”)
  if (Math.round(m / 10) * 10 < 1000) return `około ${Math.max(10, Math.round(m / 10) * 10)} metrów`;
  return `około ${(Math.round(m / 100) / 10).toFixed(1).replace(".", ",")} km`;
}
