/**
 * Kronikarz (agent na laptopie opiekuna): raport dla policji i podsumowanie dnia — lokalnie, bo to dane wrażliwe.
 *
 * Pola raportu wypełnia KOD z profilu, dziennika i rankingu Tropiciela (każde ze źródłem).
 * Model językowy może dopisać jedynie akapit „jak rozmawiać z osobą zaginioną” (policeReportBehaviorPrompt).
 */
import type { Event, LocationSample, Profile } from "../schema";
import { formatDistancePl, haversineM } from "../geo";
import { localDate, localTime } from "../time";
import type { LikelyLocation } from "../tracker";
import { osmLink } from "../liaison";

export interface PoliceReport {
  generatedAt: string;
  person: { fullName: string; birthDate: string; age: number; homeAddress: string | null; photoUri?: string };
  condition: string[];
  medications: { name: string; dose: string; schedule: string }[];
  allergies: string[];
  bloodType?: string;
  lastKnown: { time: string; lat: number; lng: number; mapLink: string; distanceFromHomeM?: number } | null;
  likely: { label: string; probability: number; reasons: string[] }[];
  contacts: { name: string; relation: string; phone: string }[];
  /** Wskazówki dla osoby, która znajdzie pacjenta (z profilu i wytycznych). */
  howToApproach: string[];
  source: string[];
}

function age(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

export function buildPoliceReport(input: { profile: Profile; now: string; lastKnown?: LocationSample | null; likely?: readonly LikelyLocation[] }): PoliceReport {
  const { profile, now, lastKnown } = input;
  const home = profile.places.find((p) => p.kind === "home");
  const id = profile.identity;
  const first = profile.contacts[0];
  return {
    generatedAt: now,
    person: {
      fullName: `${id.firstName} ${id.lastName}`,
      birthDate: id.birthDate,
      age: age(id.birthDate, localDate(now)),
      homeAddress: home?.address ?? null,
      ...(id.photoUri ? { photoUri: id.photoUri } : {}),
    },
    condition: profile.medical.conditions,
    medications: profile.medical.medications,
    allergies: profile.medical.allergies,
    ...(profile.medical.bloodType ? { bloodType: profile.medical.bloodType } : {}),
    lastKnown: lastKnown
      ? {
          time: lastKnown.ts,
          lat: lastKnown.lat,
          lng: lastKnown.lng,
          mapLink: osmLink(lastKnown),
          ...(home ? { distanceFromHomeM: Math.round(haversineM(lastKnown, home)) } : {}),
        }
      : null,
    likely: (input.likely ?? []).slice(0, 3).map((l) => ({ label: l.label, probability: l.probability, reasons: l.reasons })),
    contacts: profile.contacts.slice(0, 3).map((c) => ({ name: c.name, relation: c.relation, phone: c.phone })),
    howToApproach: [
      `Proszę zwracać się: „${id.preferredAddress}”. Mówić spokojnie, krótkimi zdaniami.`,
      "Może nie pamiętać adresu ani tego, po co wyszedł. Nie wypytywać — podpowiadać.",
      first ? `Uspokaja go wiadomość, że zaraz przyjdzie ${first.relation} (${first.name.split(" ")[0]}).` : "Zaproponować telefon do rodziny.",
      "W telefonie ma aplikację Kotwica z kartą ICE (dane i numery bliskich).",
    ],
    source: ["profile.identity", "profile.medical", ...(home ? [`profile.places[${home.id}]`] : []), ...profile.contacts.slice(0, 3).map((c) => `profile.contacts[${c.id}]`), ...(lastKnown ? ["sync.lastLocation"] : [])],
  };
}

/** Raport jako tekst do druku / odczytu przez radio. */
export function renderPoliceReport(r: PoliceReport): string {
  const L: string[] = [];
  L.push(`ZGŁOSZENIE ZAGINIĘCIA — ${r.person.fullName}, ${r.person.age} lat (ur. ${r.person.birthDate})`);
  L.push(`Sporządzono: ${localDate(r.generatedAt)} ${localTime(r.generatedAt)} (Kotwica, dane przetworzone lokalnie)`);
  if (r.person.homeAddress) L.push(`Adres zamieszkania: ${r.person.homeAddress}`);
  L.push(`Choroby: ${r.condition.join(", ") || "—"}`);
  L.push(`Leki: ${r.medications.map((m) => `${m.name} ${m.dose} (${m.schedule})`).join("; ") || "—"}`);
  L.push(`Alergie: ${r.allergies.join(", ") || "brak"}${r.bloodType ? ` · grupa krwi: ${r.bloodType}` : ""}`);
  if (r.lastKnown) {
    L.push(
      `Ostatnia znana pozycja: ${localDate(r.lastKnown.time)} ${localTime(r.lastKnown.time)}${r.lastKnown.distanceFromHomeM !== undefined ? `, ${formatDistancePl(r.lastKnown.distanceFromHomeM)} od domu` : ""} — ${r.lastKnown.mapLink}`,
    );
  }
  if (r.likely.length) {
    L.push("Najbardziej prawdopodobne miejsca:");
    r.likely.forEach((l, i) => L.push(`  ${i + 1}. ${l.label} (${Math.round(l.probability * 100)}%) — ${l.reasons.join("; ")}`));
  }
  L.push("Jak podejść:");
  r.howToApproach.forEach((h) => L.push(`  • ${h}`));
  L.push(`Kontakt z rodziną: ${r.contacts.map((c) => `${c.name} (${c.relation}) ${c.phone}`).join("; ")}`);
  return L.join("\n");
}

/** Statystyki dnia z dziennika (panel: oś czasu i alarmy). */
export function dayStats(events: readonly Event[], date: string): { alarms: number; escalations: number; maxLevel: number; actionsConfirmed: number; byType: Record<string, number> } {
  const day = events.filter((e) => localDate(e.ts) === date);
  const byType: Record<string, number> = {};
  for (const e of day) byType[e.type] = (byType[e.type] ?? 0) + 1;
  const levels = day.filter((e) => e.type === "escalation_level").map((e) => Number((e.payload as { to?: unknown }).to ?? 0));
  return {
    alarms: byType.trigger_fired ?? 0,
    escalations: levels.length,
    maxLevel: levels.length ? Math.max(...levels) : 0,
    actionsConfirmed: byType.action_confirmed ?? 0,
    byType,
  };
}

/** Minuty poza domem w każdym dniu (z próbek lokalizacji; przerwy > 15 min liczone jako 15). */
export function minutesAwayByDay(samples: readonly LocationSample[], home: { lat: number; lng: number; radiusM: number }): Record<string, number> {
  const xs = [...samples].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const out: Record<string, number> = {};
  for (let i = 0; i + 1 < xs.length; i++) {
    const s = xs[i]!;
    const day = localDate(s.ts);
    out[day] ??= 0;
    if (haversineM(s, home) <= home.radiusM + 30) continue;
    const gap = Math.min(15, (Date.parse(xs[i + 1]!.ts) - Date.parse(s.ts)) / 60000);
    out[day] += gap;
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k]!);
  return out;
}
