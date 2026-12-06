/**
 * Narzędzia Tropiciela i Kronikarza dla lokalnego modelu opiekuna (panel i JetBrains/ACP).
 * Każde narzędzie liczy wynik KODEM i zwraca go ze źródłami; model tylko formułuje odpowiedź.
 */
import type { AgentExtraTool } from "../agent";
import type { Event, LocationSample, Profile } from "../schema";
import { learnPlaces, type LearnedPlace } from "../places";
import { rankLikelyLocations } from "./index";
import { buildPoliceReport, dayStats, renderPoliceReport } from "../chronicle";
import { addDays, localDate, localTime } from "../time";
import { plPlural } from "../text";

/** Próbki lokalizacji z dziennika (zdarzenia location_sample). */
export function samplesFromEvents(events: readonly Event[]): LocationSample[] {
  return events
    .filter((e) => e.type === "location_sample")
    .map((e) => {
      const p = e.payload as { lat?: unknown; lng?: unknown; accuracyM?: unknown };
      return { lat: Number(p.lat), lng: Number(p.lng), ts: e.ts, ...(typeof p.accuracyM === "number" ? { accuracyM: p.accuracyM } : {}) };
    })
    .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
}

/** Kontekst danych opiekuna: profil + dziennik zsynchronizowany z telefonu. */
export interface CaregiverData {
  profile: Profile;
  events: readonly Event[];
}

/** Wykryte miejsca z całej historii (cache per tablica zdarzeń). */
const learnedCache = new WeakMap<readonly Event[], LearnedPlace[]>();
export function learnedFromEvents(profile: Profile, events: readonly Event[]): LearnedPlace[] {
  let l = learnedCache.get(events);
  if (!l) {
    l = learnPlaces(samplesFromEvents(events), profile);
    learnedCache.set(events, l);
  }
  return l;
}

/** @param userText pytanie opiekuna: pasujące narzędzie jest wołane z góry w trybie prefetch (model bez tool calls). */
export function caregiverTools(data: CaregiverData, userText = ""): AgentExtraTool[] {
  const { profile, events } = data;
  const lastSample = (now: string) => samplesFromEvents(events).filter((s) => s.ts <= now).at(-1) ?? null;
  const want = prefetchCaregiverTool(userText);
  const tools: AgentExtraTool[] = [
    {
      spec: {
        name: "gdzie_jest",
        description:
          "Ranking miejsc, gdzie najpewniej jest pacjent TERAZ (blackout, brak lokalizacji na żywo): z planu dnia, nawyków, historii częstych miejsc i ostatniej znanej pozycji. Wynik liczy program, ze źródłami.",
        parameters: { type: "object", properties: {} },
      },
      prefetchArgs: null,
      run(_args, env) {
        const now = env.context.now;
        const last = lastSample(now);
        const ranked = rankLikelyLocations({ profile, now, lastKnown: last, learned: learnedFromEvents(profile, events) });
        return {
          data: { now, lastKnown: last ? { time: localTime(last.ts), date: localDate(last.ts), lat: last.lat, lng: last.lng } : null, ranked },
          source: [...new Set(ranked.flatMap((r) => r.source))],
        };
      },
    },
    {
      spec: {
        name: "raport_dla_policji",
        description: "Gotowe zgłoszenie zaginięcia: dane, choroby, leki, alergie, ostatnia pozycja, najbardziej prawdopodobne miejsca, jak podejść, kontakt z rodziną.",
        parameters: { type: "object", properties: {} },
      },
      prefetchArgs: null,
      run(_args, env) {
        const now = env.context.now;
        const last = lastSample(now);
        const likely = rankLikelyLocations({ profile, now, lastKnown: last, learned: learnedFromEvents(profile, events) });
        const report = buildPoliceReport({ profile, now, lastKnown: last, likely });
        return { data: { text: renderPoliceReport(report), report }, source: report.source };
      },
    },
    {
      spec: {
        name: "czeste_miejsca",
        description: "Miejsca, w których pacjent często bywa (wykryte z historii lokalizacji): liczba wizyt, łączny czas, typowe godziny; czy są w profilu.",
        parameters: { type: "object", properties: {} },
      },
      prefetchArgs: null,
      run() {
        const learned = learnedFromEvents(profile, events);
        const named = learned.map((l) => {
          const pl = l.matchedPlaceId ? profile.places.find((p) => p.id === l.matchedPlaceId) : undefined;
          const topHour = l.hours.indexOf(Math.max(...l.hours));
          return { id: l.id, name: pl?.name ?? "nowe miejsce (do zatwierdzenia)", visits: l.visits, hours: Math.round(l.totalMinutes / 60), typicalHour: `${topHour}:00`, inProfile: !!pl };
        });
        return { data: { places: named }, source: learned.map((l) => `places.learned[${l.id}]`) };
      },
    },
    {
      spec: {
        name: "podsumowanie_dnia",
        description: "Statystyki dnia z dziennika: alarmy, eskalacje, maks. poziom, potwierdzone akcje. Parametr date YYYY-MM-DD (domyślnie wczoraj).",
        parameters: { type: "object", properties: { date: { type: "string" } } },
      },
      prefetchArgs: null,
      run(args, env) {
        const date = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : addDays(localDate(env.context.now), -1);
        return { data: { date, ...dayStats(events, date) }, source: ["log.events"] };
      },
    },
  ];
  return tools.map((t) => ({ ...t, prefetchArgs: t.spec.name === want ? {} : null }));
}

/** Narzędzie, które warto wywołać z góry (tryb prefetch) dla danego pytania opiekuna. */
export function prefetchCaregiverTool(userText: string): string | null {
  const t = userText.toLowerCase();
  if (/polic|zgłosz|zglosz|raport|zaginię|zaginie/.test(t)) return "raport_dla_policji";
  // „gdzie lubi bywać” to pytanie o nawyki, nie o to, gdzie jest teraz — sprawdzamy przed „gdzie”
  if (/częst|czest|bywa|lubi|ulubion/.test(t)) return "czeste_miejsca";
  if (/gdzie|szuka|zgubi|nie wrócił|nie wrocil|może być|moze byc/.test(t)) return "gdzie_jest";
  if (/podsumuj|wczoraj|jak minął|jak minal|dzień|dzien/.test(t)) return "podsumowanie_dnia";
  return null;
}

/** Zwięzłe podsumowanie rankingu (gdy model poda inne liczby, niż policzył program). */
export function searchSummary(ranked: readonly { label: string; probability: number; reasons: string[] }[]): string {
  const top = ranked.slice(0, 3);
  if (!top.length) return "Brak danych do oceny, gdzie może być. Proszę zadzwonić pod 112 i podać ostatnie znane miejsce.";
  return `Najpierw sprawdź: ${top.map((r, i) => `${i + 1}) ${r.label} — ${Math.round(r.probability * 100)}% (${r.reasons[0] ?? "historia"})`).join("; ")}.`;
}

/** Czy wszystkie procenty w odpowiedzi modelu pochodzą z rankingu (±1 pp). */
export function percentagesMatch(say: string, ranked: readonly { probability: number }[]): boolean {
  const allowed = ranked.map((r) => Math.round(r.probability * 100));
  const found = [...say.matchAll(/(\d{1,3})\s?%/g)].map((m) => Number(m[1]));
  return found.every((n) => allowed.some((a) => Math.abs(a - n) <= 1));
}

/**
 * Pytania, na które odpowiedź w całości liczy kod (raport dla policji, częste miejsca): zwracamy ją od razu,
 * bez modelu — szybciej (sekunda zamiast minuty) i bez ryzyka, że model skróci lub przekręci fakty.
 */
export function directCaregiverAnswer(data: CaregiverData, userText: string, now: string): { tool: string; say: string; citations: string[] } | null {
  const tool = prefetchCaregiverTool(userText);
  const env = { profile: data.profile, context: { now } };
  const t = caregiverTools(data, userText).find((x) => x.spec.name === tool);
  if (!t || (tool !== "raport_dla_policji" && tool !== "czeste_miejsca")) return null;
  const r = t.run({}, env);
  if (tool === "raport_dla_policji") return { tool, say: (r.data as { text: string }).text, citations: r.source };
  const places = (r.data as { places: { name: string; visits: number; hours: number; typicalHour: string; inProfile: boolean }[] }).places.filter((p) => p.name !== "Dom");
  const fmt = (p: (typeof places)[number]) =>
    `${p.inProfile ? p.name : "nowe miejsce (do zatwierdzenia w panelu)"} — ${plPlural(p.visits, "wizyta", "wizyty", "wizyt")}, zwykle ok. ${p.typicalHour}`;
  return {
    tool,
    say: places.length ? `Z historii z ostatnich 14 dni tata najczęściej bywa: ${places.slice(0, 5).map(fmt).join("; ")}.` : "Brak historii lokalizacji — telefon jeszcze się nie zsynchronizował.",
    citations: r.source,
  };
}
