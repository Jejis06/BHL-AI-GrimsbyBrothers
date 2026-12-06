/**
 * Plan poszukiwań dla opiekuna (Tropiciel + Łącznik + Nawigator + Kronikarz razem).
 *
 * Z rankingu miejsc, kontaktów i grafu ulic kod układa konkretne kroki: kogo poprosić o pomoc
 * (znajomy mieszkający najbliżej najbardziej prawdopodobnego miejsca), trasę obejścia od domu
 * przez kolejne miejsca (A* po OSM) z opisem, czego wypatrywać, kto zostaje w domu i do kiedy
 * szukać samemu, zanim zadzwonić pod 112 z gotowym raportem. Wszystko deterministyczne, ze źródłami.
 */
import type { Profile } from "../schema";
import { formatDistancePl, haversineM, type LatLng } from "../geo";
import { addMinutesIso, localTime } from "../time";
import { normalizePl } from "../text";
import { routeTo, type StreetGraph } from "../navigator";
import type { LikelyLocation } from "./index";

export type SearchStepKind = "call" | "stay" | "go" | "police";

export interface SearchStep {
  n: number;
  kind: SearchStepKind;
  title: string;
  detail: string;
  /** Czego wypatrywać na miejscu (opis rozpoznawczy z profilu). */
  lookFor?: string;
  placeId?: string;
  contactId?: string;
  phone?: string;
  lat?: number;
  lng?: number;
  /** Marsz od poprzedniego punktu. */
  distanceM?: number;
  walkMin?: number;
  probability?: number;
  source: string[];
}

export interface SearchPlan {
  steps: SearchStep[];
  /** Trasa obejścia (dom → miejsca), do narysowania na mapie. */
  route: LatLng[];
  totalM: number;
  totalMin: number;
  /** Do której godziny szukać samemu, zanim zadzwonić pod 112. */
  callPoliceBy: string;
}

export interface SearchPlanInput {
  profile: Profile;
  now: string;
  ranked: readonly LikelyLocation[];
  graph?: StreetGraph | null;
  /** Maks. liczba miejsc do obejścia. */
  maxPlaces?: number;
  /** Zapas czasu (min) po obejściu, zanim zgłosić zaginięcie. */
  bufferMin?: number;
}

const friendPlace = (profile: Profile, name: string) => {
  const stem = normalizePl(name.split(/\s+/)[0] ?? "").slice(0, 2);
  return profile.places.find((p) => p.kind === "friend" && normalizePl(p.name).split(/\s+/).some((w) => w.startsWith(stem)));
};

export function buildSearchPlan(input: SearchPlanInput): SearchPlan {
  const { profile, now, ranked, graph = null } = input;
  const maxPlaces = input.maxPlaces ?? 3;
  const bufferMin = input.bufferMin ?? 30;
  const home = profile.places.find((p) => p.kind === "home");
  const targets = ranked.filter((r) => r.placeId !== home?.id && r.probability >= 0.08).slice(0, maxPlaces);
  const steps: SearchStep[] = [];
  let n = 1;

  // 1) pomoc z najbliższej okolicy: znajomy mieszkający najbliżej najbardziej prawdopodobnego miejsca
  const top = targets[0];
  const helpers = profile.contacts
    .slice(1) // pierwszy kontakt to opiekun, który właśnie szuka
    .map((c) => ({ c, place: friendPlace(profile, c.name) }))
    .filter((x) => x.place);
  if (top && helpers.length) {
    const best = helpers.map((x) => ({ ...x, d: haversineM(x.place!, top) })).sort((a, b) => a.d - b.d)[0]!;
    steps.push({
      n: n++,
      kind: "call",
      title: `Zadzwoń do: ${best.c.name.split(" ")[0]} (${best.c.relation})`,
      detail: `Mieszka ${formatDistancePl(best.d)} od miejsca „${top.label}”. Poproś o sprawdzenie tego miejsca, zanim dojdziesz. Kto pierwszy zobaczy tatę, zostaje z nim i daje znać pozostałym.`,
      contactId: best.c.id,
      phone: best.c.phone,
      source: [`profile.contacts[${best.c.id}]`, `profile.places[${best.place!.id}]`],
    });
  }

  // 2) ktoś zostaje w domu — tata może wrócić sam
  const homeRank = ranked.find((r) => r.placeId === home?.id);
  if (home) {
    const other = profile.contacts.slice(1).find((c) => !friendPlace(profile, c.name)) ?? profile.contacts[1];
    steps.push({
      n: n++,
      kind: "stay",
      title: "Niech ktoś zostanie w domu",
      detail: `Tata może wrócić sam${homeRank ? ` (${Math.round(homeRank.probability * 100)}%)` : ""}. ${other ? `Kontakt w razie potrzeby: ${other.name} (${other.relation}) albo sąsiad.` : "Poproś sąsiada."} Zostaw kartkę na drzwiach z numerem telefonu.`,
      placeId: home.id,
      source: [...new Set([`profile.places[${home.id}]`, ...(homeRank ? homeRank.source : [])])],
    });
  }

  // 3) obejście miejsc od domu, po ulicach
  const route: LatLng[] = [];
  let from: LatLng | undefined = home;
  let totalM = 0;
  let totalMin = 0;
  for (const t of targets) {
    const place = t.placeId ? profile.places.find((p) => p.id === t.placeId) : undefined;
    const r = from ? routeTo(graph, from, t, t.label) : null;
    if (r) {
      route.push(...r.points);
      totalM += r.distanceM;
      totalMin += r.etaMin;
    }
    steps.push({
      n: n++,
      kind: "go",
      title: `Idź: ${t.label} — ${Math.round(t.probability * 100)}%`,
      detail: `${t.reasons[0] ?? "częste miejsce taty"}${r ? ` · ${formatDistancePl(r.distanceM)} pieszo, ok. ${r.etaMin} min` : ""}.`,
      ...(place?.description ? { lookFor: place.description } : {}),
      ...(t.placeId ? { placeId: t.placeId } : {}),
      lat: t.lat,
      lng: t.lng,
      ...(r ? { distanceM: r.distanceM, walkMin: r.etaMin } : {}),
      probability: t.probability,
      source: t.source,
    });
    from = t;
  }

  // 4) zgłoszenie zaginięcia — z gotowym raportem
  const callPoliceBy = addMinutesIso(now, totalMin + bufferMin);
  steps.push({
    n: n++,
    kind: "police",
    title: `Jeśli do ${localTime(callPoliceBy)} nie znajdziesz taty — zadzwoń pod 112`,
    detail: "Raport dla policji jest gotowy poniżej: dane, leki, alergie, ostatnia pozycja i miejsca do sprawdzenia. Zaginięcie zgłasza się od razu — nie trzeba czekać 24 godzin.",
    phone: "112",
    source: ["profile.identity", "profile.medical"],
  });

  return { steps, route, totalM, totalMin, callPoliceBy };
}
