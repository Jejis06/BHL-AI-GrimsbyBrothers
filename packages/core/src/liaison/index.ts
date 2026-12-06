/**
 * Łącznik (agent na telefonie): gdy pacjent się zgubił, a jest zasięg — kogo powiadomić i co napisać.
 *
 * - rankContacts: kolejność kontaktów z profilu + reguły z notatek („dzwonić w pierwszej kolejności”,
 *   „najlepiej po 16:00”) + odległość do znajomego, jeśli jego miejsce jest w profilu.
 * - draftSms: treść z FAKTÓW liczonych przez kod (imię, ulica, odległość od domu, godzina, link z położeniem
 *   tylko dla kontaktów ze zgodą `shareLocation`) + stan pacjenta od Tłumacza i jego własne słowa w cudzysłowie.
 * Wysłanie robi aplikacja (iOS: gotowa wiadomość, jedno dotknięcie). Bez zasięgu — kolejka w aplikacji.
 */
import type { Contact, LocationSample, Profile } from "../schema";
import { formatDistancePl, haversineM, navigation, type LatLng } from "../geo";
import { localTime, minutesOfDay } from "../time";
import { normalizePl } from "../text";
import type { Intent } from "../interpreter";

export interface RankedContact {
  contact: Contact;
  score: number;
  /** Uzasadnienie po polsku, np. „pierwsza w kolejności; mieszka 2,1 km stąd”. */
  reasons: string[];
  /** Odległość od pacjenta do miejsca tej osoby, jeśli znane. */
  distanceM?: number;
  source: string[];
}

/** „po 16:00”, „przed 9:00” w notatce kontaktu → okno dostępności. */
export function availabilityFromNotes(notes: string | undefined): { after?: string; before?: string } {
  const t = normalizePl(notes ?? "");
  const after = /po (\d{1,2})(?::(\d{2}))?/.exec(t);
  const before = /przed (\d{1,2})(?::(\d{2}))?/.exec(t);
  const hhmm = (m: RegExpExecArray | null) => (m ? `${m[1]!.padStart(2, "0")}:${m[2] ?? "00"}` : undefined);
  const out: { after?: string; before?: string } = {};
  const a = hhmm(after);
  const b = hhmm(before);
  if (a) out.after = a;
  if (b) out.before = b;
  return out;
}

/** Ranking kontaktów do powiadomienia teraz. */
export function rankContacts(profile: Profile, now: string, at?: LatLng | null): RankedContact[] {
  const time = minutesOfDay(localTime(now));
  return profile.contacts
    .map((c, i) => {
      const reasons: string[] = [];
      let score = 1 - i * 0.15;
      if (i === 0) reasons.push("pierwsza osoba w kolejności dzwonienia");
      if (/pierwszej kolejnosci|glowna opiekun/.test(normalizePl(c.notes ?? ""))) {
        score += 0.3;
        reasons.push("opiekun główny");
      }
      const av = availabilityFromNotes(c.notes);
      if (av.after && time < minutesOfDay(av.after)) {
        score -= 0.4;
        reasons.push(`najlepiej dzwonić po ${av.after}`);
      }
      if (av.before && time > minutesOfDay(av.before)) {
        score -= 0.4;
        reasons.push(`najlepiej dzwonić przed ${av.before}`);
      }
      const stem = normalizePl(c.name.split(/\s+/)[0] ?? "").slice(0, 2);
      const home = profile.places.find((p) => p.kind === "friend" && normalizePl(p.name).split(/\s+/).some((w) => w.startsWith(stem)));
      const source = [`profile.contacts[${c.id}]`];
      let distanceM: number | undefined;
      if (home && at) {
        distanceM = Math.round(haversineM(at, home));
        source.push(`profile.places[${home.id}]`);
        if (distanceM < 1000) {
          score += 0.35;
          reasons.push(`mieszka ${formatDistancePl(distanceM)} stąd — może przyjść`);
        }
      }
      return { contact: c, score, reasons, source, ...(distanceM !== undefined ? { distanceM } : {}) };
    })
    .sort((a, b) => b.score - a.score);
}

export interface SmsDraft {
  contactId: string;
  to: string;
  body: string;
  includesLocation: boolean;
  source: string[];
}

export interface DraftSmsInput {
  profile: Profile;
  contact: Contact;
  now: string;
  location?: LocationSample | null;
  /** Najbliższa ulica z grafu ulic (Nawigator), jeśli znana. */
  nearestStreet?: string;
  intent?: Intent;
  /** Dokładne słowa pacjenta (trafiają w cudzysłowie). */
  patientWords?: string;
}

const STATE_TEXT: Partial<Record<Intent, string>> = {
  scared: "boi się",
  lost: "nie wie, gdzie jest",
  contact: "prosi o kontakt",
  go_home: "chce wrócić do domu",
  go_place: "jest w drodze",
};

/** Link z położeniem do mapy (OSM — bez kont i bez śledzenia). */
export function osmLink(p: LatLng): string {
  return `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(5)}&mlon=${p.lng.toFixed(5)}#map=18/${p.lat.toFixed(5)}/${p.lng.toFixed(5)}`;
}

/** Treść SMS-a z faktów. Położenie tylko za zgodą opiekuna (contact.shareLocation). */
export function draftSms(input: DraftSmsInput): SmsDraft {
  const { profile, contact, now, location, nearestStreet, intent, patientWords } = input;
  const who = profile.identity.firstName;
  const consent = contact.shareLocation === true;
  const parts: string[] = [`Wracamy: ${who} potrzebuje pomocy (${localTime(now)}).`];
  if (intent && STATE_TEXT[intent]) parts.push(`${who} ${STATE_TEXT[intent]}.`);
  if (patientWords?.trim()) parts.push(`Mówi: „${patientWords.trim().slice(0, 120)}”.`);
  const source = [`profile.contacts[${contact.id}]`, "profile.identity"];
  if (consent && location) {
    const home = profile.places.find((p) => p.kind === "home");
    if (nearestStreet) parts.push(`Jest przy ul. ${nearestStreet}.`);
    if (home) {
      const nav = navigation(location, home);
      parts.push(`Dom: ${formatDistancePl(nav.distanceM)}, kierunek ${nav.direction}.`);
      source.push(`profile.places[${home.id}]`);
    }
    parts.push(`Położenie: ${osmLink(location)}`);
    source.push("context.location");
  } else {
    parts.push("Proszę zadzwonić.");
  }
  return { contactId: contact.id, to: contact.phone, body: parts.join(" "), includesLocation: consent && !!location, source };
}
