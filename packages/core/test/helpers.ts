import raw from "../../../data/profiles/jan-kowalski.json";
import { parseProfile, type LocationSample, type Profile } from "../src";

export const profile: Profile = parseProfile(raw);
export const clone = (): Profile => JSON.parse(JSON.stringify(profile)) as Profile;
export const place = (id: string) => profile.places.find((p) => p.id === id)!;

/** Punkt przesunięty o dy/dx metrów od miejsca (przybliżenie lokalne). */
export function offset(id: string, northM: number, eastM = 0): { lat: number; lng: number } {
  const p = place(id);
  return { lat: p.lat + northM / 111_320, lng: p.lng + eastM / (111_320 * Math.cos((p.lat * Math.PI) / 180)) };
}

export const at = (time: string, pt: { lat: number; lng: number }): LocationSample => ({ ...pt, ts: `2026-12-06T${time}:00+01:00` });
export const iso = (time: string, date = "2026-12-06") => `${date}T${time}:00+01:00`;
