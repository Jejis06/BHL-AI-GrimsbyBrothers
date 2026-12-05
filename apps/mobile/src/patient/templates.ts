import {
  addDays,
  localDate,
  formatDistancePl,
  getCurrentContext,
  getIdentity,
  getRouteHome,
  getTodayPlan,
  honorific,
  localTime,
  type AgentContext,
  type Profile,
} from "@kotwica/core";
import { nowIso } from "../clock";
import { getLastLocation } from "../monitoring/locationStore";

/**
 * Kafelki ekranu głównego działają BEZ LLM (SPEC §5 „Fallback bez modelu”):
 * tekst z szablonu + dane z narzędzi read-only core, zawsze ze źródłem.
 */

export interface TileAnswer {
  text: string;
  source: string[];
}

/** Bieżący kontekst dla narzędzi i agenta: zegar aplikacji + ostatnia lokalizacja (GPS albo symulacja DEV). */
export function currentContext(): AgentContext {
  return { now: nowIso(), location: getLastLocation() };
}

/** Zdanie z jedną kropką na końcu (opisy w profilu bywają już zakończone kropką). */
const sentence = (t: string) => `${t.trim().replace(/[.!?]+$/, "")}.`;

function years(n: number): string {
  if (n === 1) return "rok";
  const d = n % 10;
  const dd = n % 100;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? "lata" : "lat";
}

export function whoAmI(profile: Profile, context: AgentContext): TileAnswer {
  const r = getIdentity({ profile, context });
  const p = honorific(profile);
  const d = r.data;
  const lines = [
    `${d.preferredAddress}, nazywa się ${p} ${d.firstName} ${d.lastName}.`,
    `Ma ${p} ${d.age} ${years(d.age)}.`,
    ...(d.homeAddress ? [`Mieszka ${p} pod adresem: ${d.homeAddress}.`] : []),
    d.shortBio,
  ];
  return { text: lines.join(" "), source: r.source };
}

export function whereAmIGoing(profile: Profile, context: AgentContext): TileAnswer {
  const p = honorific(profile);
  const addr = profile.identity.preferredAddress;
  const ctx = getCurrentContext({ profile, context });
  const active = ctx.data.activeTask;
  if (active) {
    const place = profile.places.find((x) => x.name === active.placeName);
    return {
      text: [
        `${addr}, teraz ${p} idzie: ${active.title}${active.placeName ? `, ${active.placeName}` : ""}.`,
        ...(active.why ? [sentence(`Po co: ${active.why}`)] : []),
        ...(place?.description ? [sentence(`To miejsce: ${place.description}`)] : []),
      ].join(" "),
      source: ctx.source,
    };
  }
  const plan = getTodayPlan({ profile, context });
  const nowHm = localTime(context.now);
  const next = plan.data.items.find((i) => i.time >= nowHm && i.status !== "done");
  if (next) {
    const place = next.placeId ? profile.places.find((x) => x.id === next.placeId) : undefined;
    return {
      text: [
        `${addr}, następne dziś o ${next.time}: ${next.title}${next.placeName ? `, ${next.placeName}` : ""}.`,
        ...(next.why ? [sentence(`Po co: ${next.why}`)] : []),
        ...(place?.description ? [sentence(`To miejsce: ${place.description}`)] : []),
      ].join(" "),
      source: [next.source, ...(place ? [`profile.places[${place.id}]`] : [])],
    };
  }
  const tomorrow = getTodayPlan({ profile, context }, { date: addDays(localDate(context.now), 1) });
  const first = tomorrow.data.items.find((i) => i.status !== "done");
  if (first) {
    return {
      text: `${addr}, na dziś nie ma już zapisanych wyjść. Jutro o ${first.time}: ${first.title}${first.placeName ? `, ${first.placeName}` : ""}.`,
      source: [first.source],
    };
  }
  return { text: `${addr}, na dziś nie ma już zapisanych wyjść.`, source: ["profile.tasks", "profile.routines"] };
}

export function routeHome(profile: Profile, context: AgentContext): TileAnswer {
  const r = getRouteHome({ profile, context });
  const d = r.data;
  const addr = profile.identity.preferredAddress;
  if (!d.address) return { text: `${addr}, nie mam zapisanego adresu domu. Zadzwońmy do bliskiej osoby.`, source: r.source };
  if (d.inside) return { text: `${addr}, jest ${honorific(profile)} w domu.`, source: r.source };
  const lines = [`${addr}, dom: ${d.address}.`, ...(d.description ? [sentence(d.description)] : [])];
  if (d.nav) lines.push(`Do domu jest ${formatDistancePl(d.nav.distanceM)}, w kierunku: ${d.nav.direction}.`);
  return { text: lines.join(" "), source: r.source };
}

/**
 * Karta ICE (SPEC §6 L4): dane dla przechodnia / ratownika, wyłącznie z profilu.
 * `speech` — komunikat do głośnego odczytu, pisany w pierwszej osobie (mówi „pacjent”).
 */
export interface IceCardData {
  fullName: string;
  conditions: string[];
  homeAddress: string | null;
  contacts: { id: string; name: string; relation: string; phone: string }[];
  medications: string[];
  allergies: string[];
  bloodType: string | null;
  speech: string;
  source: string[];
}

export function iceCard(profile: Profile): IceCardData {
  const { identity, medical } = profile;
  const home = profile.places.find((p) => p.kind === "home");
  const fullName = `${identity.firstName} ${identity.lastName}`;
  const contacts = profile.contacts.map((c) => ({ id: c.id, name: c.name, relation: c.relation, phone: c.phone }));
  const first = contacts[0];
  const speech = [
    `Dzień dobry. Nazywam się ${fullName}.`,
    ...(medical.conditions.length ? [`Choroby: ${medical.conditions.join(", ")}.`] : []),
    ...(home ? [`Mieszkam: ${home.address}.`] : []),
    ...(first ? [`Proszę zadzwonić do: ${first.name}, ${first.relation}, telefon ${first.phone}.`] : []),
    "Dziękuję za pomoc.",
  ].join(" ");
  return {
    fullName,
    conditions: medical.conditions,
    homeAddress: home?.address ?? null,
    contacts,
    medications: medical.medications.map((m) => `${m.name} ${m.dose} (${m.schedule})`),
    allergies: medical.allergies,
    bloodType: medical.bloodType ?? null,
    speech,
    source: ["profile.identity", "profile.medical", "profile.contacts", ...(home ? [`profile.places[${home.id}]`] : [])],
  };
}

const SECTION_PL: Record<string, string> = {
  identity: "tożsamość",
  contacts: "kontakty",
  places: "miejsca",
  tasks: "zadania",
  routines: "nawyki",
  medical: "zdrowie",
  preferences: "ustawienia",
};

/** „profile.contacts[anna]” → „profil → kontakty (Anna Kowalska)”. */
export function citationLabel(src: string, profile: Profile): string {
  const m = /^profile\.(\w+)(?:\[([^\]]+)\])?/.exec(src);
  if (m) {
    const [, section = "", id] = m;
    const list = (profile as unknown as Record<string, unknown>)[section];
    let name: string | undefined;
    if (id && Array.isArray(list)) {
      const item = list.find((x: { id?: string }) => x?.id === id) as { name?: string; title?: string } | undefined;
      name = item?.name ?? item?.title;
    }
    return `profil → ${SECTION_PL[section] ?? section}${name ? ` (${name})` : ""}`;
  }
  if (src.startsWith("context.")) return "bieżąca sytuacja";
  if (src.startsWith("guidelines/")) return `wytyczne → ${src.slice("guidelines/".length).replace(".md#", ", ")}`;
  if (src.startsWith("log.")) return "dziennik";
  return src;
}

export function citationsText(sources: readonly string[], profile: Profile): string {
  const labels = [...new Set(sources.map((s) => citationLabel(s, profile)))];
  return labels.length ? `źródło: ${labels.join("; ")}` : "";
}
