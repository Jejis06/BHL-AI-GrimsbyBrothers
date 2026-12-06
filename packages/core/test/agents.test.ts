import { describe, expect, it } from "vitest";
import {
  AGENTS,
  EmbeddingIntentClassifier,
  buildCrisisOptions,
  buildPoliceReport,
  classifyIntentKeywords,
  detectStays,
  draftSms,
  learnPlaces,
  loadStreetGraph,
  rankContacts,
  rankLikelyLocations,
  renderPoliceReport,
  routeProgress,
  routeTo,
  suggestPlaces,
  type EmbeddingProvider,
  type LocationSample,
  type StreetGraphFile,
} from "../src";
import { clone, iso, offset, profile } from "./helpers";

describe("rejestr agentów", () => {
  it("6 agentów, wszyscy offline", () => {
    expect(AGENTS).toHaveLength(6);
    expect(AGENTS.every((a) => a.worksOffline)).toBe(true);
  });
});

describe("Tłumacz", () => {
  const cases: [string, string, string?][] = [
    ["nie wiem, boję się", "scared"],
    ["po co ja tu przyszedłem?", "lost"],
    ["zmieniłem zdanie, idę najpierw do Ewy", "go_place", "ewa-home"],
    ["chcę wrócić do domu", "go_home"],
    ["zadzwoń do córki", "contact"],
    ["tak, pamiętam, wszystko w porządku", "ok"],
    ["miałem być u lekarza", "go_place", "clinic"],
    ["", "unknown"],
  ];
  it.each(cases)("słowa kluczowe: „%s” → %s", (text, intent, placeId) => {
    const r = classifyIntentKeywords(text, profile);
    expect(r.intent).toBe(intent);
    if (placeId) expect(r.placeId).toBe(placeId);
  });

  it("opcje: strach + zasięg → telefon na górze, dom zawsze, max 4", () => {
    const opts = buildCrisisOptions({ profile, context: { now: iso("09:00"), activeTaskId: "t1" }, intent: classifyIntentKeywords("boję się", profile), network: "online" });
    expect(opts[0]).toMatchObject({ kind: "call", contactId: "anna" });
    expect(opts.some((o) => o.id === "nav:home")).toBe(true);
    expect(opts.length).toBeLessThanOrEqual(4);
  });
  it("opcje: bez zasięgu → najpierw nawigacja, SMS do kolejki zamiast telefonu", () => {
    const opts = buildCrisisOptions({ profile, context: { now: iso("09:00") }, intent: classifyIntentKeywords("idę do Ewy", profile), network: "offline" });
    expect(opts[0]).toMatchObject({ kind: "navigate", placeId: "ewa-home" });
    expect(opts.some((o) => o.kind === "call")).toBe(false);
  });
  it("opcje: niezatwierdzone miejsca nie są celem nawigacji", () => {
    const p = clone();
    p.places.find((x) => x.id === "ewa-home")!.confirmed = false;
    const opts = buildCrisisOptions({ profile: p, context: { now: iso("09:00") }, intent: classifyIntentKeywords("idę do Ewy", p), network: "offline" });
    expect(opts.some((o) => o.placeId === "ewa-home")).toBe(false);
  });

  it("klasyfikator embeddingowy: k-NN + próg pewności", async () => {
    // sztuczny „model”: wektor = obecność słów-kluczy (wystarczy do testu mechaniki)
    const keys = ["dom", "boj", "zadzwon", "gdzie", "ewy", "pamietam"];
    const fake: EmbeddingProvider = {
      id: "fake",
      embed: async (texts) => texts.map((t) => keys.map((k) => (t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").includes(k) ? 1 : 0))),
    };
    const clf = new EmbeddingIntentClassifier(fake, { minSimilarity: 0.5, minMargin: 0 });
    await clf.init();
    expect((await clf.classify("chcę do domu", profile)).intent).toBe("go_home");
    expect((await clf.classify("xyz qwerty", profile)).intent).toBe("unknown");
  });
});

describe("Łącznik", () => {
  it("ranking: Anna pierwsza; rano Piotr spada (po 16:00); Ewa blisko → w górę", () => {
    const at = offset("ewa-home", 200);
    const r = rankContacts(profile, iso("10:00"), at);
    expect(r[0]!.contact.id).toBe("anna");
    const ewa = r.find((x) => x.contact.id === "ewa")!;
    expect(ewa.reasons.join()).toContain("może przyjść");
    expect(r.find((x) => x.contact.id === "piotr")!.reasons.join()).toContain("po 16:00");
  });
  it("SMS: położenie tylko za zgodą", () => {
    const loc = { ...offset("home", -800), ts: iso("10:00") };
    const noConsent = draftSms({ profile, contact: { ...profile.contacts[0]!, shareLocation: false }, now: iso("10:00"), location: loc, intent: "lost", patientWords: "nie wiem gdzie jestem" });
    expect(noConsent.includesLocation).toBe(false);
    expect(noConsent.body).toContain("nie wie, gdzie jest");
    expect(noConsent.body).not.toContain("openstreetmap");
    const withConsent = draftSms({ profile, contact: { ...profile.contacts[0]!, shareLocation: true }, now: iso("10:00"), location: loc, nearestStreet: "Racławicka" });
    expect(withConsent.includesLocation).toBe(true);
    expect(withConsent.body).toContain("ul. Racławicka");
    expect(withConsent.body).toContain("openstreetmap.org");
  });
});

describe("Nawigator", () => {
  // mała siatka ulic: 3×3 węzły co ~100 m; ulica „Pozioma” i „Pionowa”
  const lat0 = 52.2;
  const lng0 = 21.0;
  const dLat = 0.0009;
  const dLng = 0.00147;
  const nodes: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) nodes.push(lat0 + r * dLat, lng0 + c * dLng);
  const id = (r: number, c: number) => r * 3 + c;
  const edges: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) edges.push(id(r, c), id(r, c + 1), 0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 2; r++) edges.push(id(r, c), id(r + 1, c), 1);
  const file: StreetGraphFile = { v: 1, bbox: [lat0, lng0, lat0 + 2 * dLat, lng0 + 2 * dLng], nodes, edges, names: ["Pozioma", "Pionowa"], attribution: "test" };
  const g = loadStreetGraph(file);

  it("A* po ulicach: z rogu do rogu ~400 m, kroki z nazwami i skrętem", () => {
    const r = routeTo(g, { lat: lat0, lng: lng0 }, { lat: lat0 + 2 * dLat, lng: lng0 + 2 * dLng }, "dom");
    expect(r.mode).toBe("graph");
    expect(r.distanceM).toBeGreaterThan(380);
    expect(r.distanceM).toBeLessThan(420);
    expect(r.steps.length).toBeGreaterThanOrEqual(2);
    expect(r.steps.some((s) => /Skręć w (lewo|prawo)/.test(s.instruction))).toBe(true);
    expect(r.steps.at(-1)!.instruction).toContain("do celu: dom");
  });
  it("bez grafu lub poza wycinkiem → linia prosta z kierunkiem", () => {
    const r = routeTo(null, { lat: 52.2, lng: 21.0 }, { lat: 52.21, lng: 21.0 }, "dom");
    expect(r.mode).toBe("straight");
    expect(r.steps[0]!.instruction).toContain("północ");
  });
  it("postęp: zejście z trasy i dotarcie", () => {
    const r = routeTo(g, { lat: lat0, lng: lng0 }, { lat: lat0 + 2 * dLat, lng: lng0 }, "park");
    expect(routeProgress(r, { lat: lat0 + dLat, lng: lng0 }).offRoute).toBe(false);
    expect(routeProgress(r, { lat: lat0 + dLat, lng: lng0 + 0.003 }).offRoute).toBe(true);
    expect(routeProgress(r, { lat: lat0 + 2 * dLat, lng: lng0 }).arrived).toBe(true);
  });
  it("strzałka patrzy ok. 25 m do przodu, nie na węzeł tuż obok", () => {
    // węzeł 2 m na wschód od pacjenta, trasa dalej idzie na północ
    const pts = [{ lat: lat0, lng: lng0 }, { lat: lat0 + 0.00001, lng: lng0 + 0.00003 }, { lat: lat0 + 0.002, lng: lng0 }];
    const r = { points: pts, distanceM: 222, etaMin: 5, steps: [{ instruction: "Idź", distanceM: 222, fromIndex: 0 }], mode: "graph" as const };
    const p = routeProgress(r, { lat: lat0, lng: lng0 + 0.00001 });
    expect(p.direction).toBe("północ");
  });
});

describe("Wykrywanie miejsc", () => {
  // 3 wizyty w tym samym nowym miejscu (kawiarnia) + 2 w parku + przejścia
  const cafe = offset("home", 300, 300);
  const park = offset("park", 0);
  const samples: LocationSample[] = [];
  const stay = (day: string, h: number, p: { lat: number; lng: number }, minutes: number) => {
    for (let m = 0; m <= minutes; m += 5) {
      const t = h * 60 + m;
      samples.push({ lat: p.lat + (m % 2) * 0.00003, lng: p.lng, ts: `${day}T${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}:00+01:00` });
    }
  };
  ["2026-11-30", "2026-12-01", "2026-12-02"].forEach((d) => stay(d, 14, cafe, 40));
  ["2026-11-30", "2026-12-02"].forEach((d) => stay(d, 10, park, 45));
  it("postoje i miejsca ze statystykami; park dopasowany do profilu, kawiarnia jako propozycja", () => {
    expect(detectStays(samples).length).toBe(5);
    const learned = learnPlaces(samples, profile);
    expect(learned).toHaveLength(2);
    const c = learned.find((l) => !l.matchedPlaceId)!;
    expect(c.visits).toBe(3);
    expect(c.hours[14]).toBe(3);
    expect(learned.find((l) => l.matchedPlaceId === "park")).toBeDefined();
    expect(suggestPlaces(learned)[0]).toMatchObject({ source: "learned", confirmed: false });
  });
});

describe("Tropiciel i Kronikarz", () => {
  it("ranking: wizyta o 9:00 (niedziela 7.12) → przychodnia na górze, ze źródłami", () => {
    const last = { ...offset("home", 150), ts: "2026-12-07T08:40:00+01:00" };
    const r = rankLikelyLocations({ profile, now: "2026-12-07T09:10:00+01:00", lastKnown: last });
    expect(r[0]!.placeId).toBe("clinic");
    expect(r[0]!.source).toContain("profile.tasks[t2]");
    expect(r.reduce((n, x) => n + x.probability, 0)).toBeGreaterThan(0.95);
  });
  it("raport dla policji: dane z profilu, top miejsca, jak podejść", () => {
    const last = { ...offset("home", 150), ts: "2026-12-07T08:40:00+01:00" };
    const likely = rankLikelyLocations({ profile, now: "2026-12-07T09:10:00+01:00", lastKnown: last });
    const rep = buildPoliceReport({ profile, now: "2026-12-07T09:15:00+01:00", lastKnown: last, likely });
    expect(rep.person.fullName).toBe("Jan Kowalski");
    expect(rep.allergies).toContain("penicylina");
    expect(rep.likely).toHaveLength(3);
    const txt = renderPoliceReport(rep);
    expect(txt).toContain("ZGŁOSZENIE ZAGINIĘCIA");
    expect(txt).toContain("Panie Janie");
  });
});

describe("Tłumacz: hybryda i bezpieczne „ok”", async () => {
  const { classifyIntent } = await import("../src");
  // „model”: zawsze wektor jak przykłady „ok” → ok z pewnością zależną od podobieństwa do innych klas
  const okLike: EmbeddingProvider = { id: "ok", embed: async (texts) => texts.map(() => [1, 0]) };
  it("niepewne „ok” → unknown, a hybryda sięga po słowa kluczowe", async () => {
    // tylko przykłady „ok” → model zawsze wybiera „ok”, ale z pewnością poniżej progu (1.01) → unknown
    const examples = { go_home: [], go_place: [], contact: [], scared: [], lost: [], ok: ["wszystko dobrze"] };
    const clf = new EmbeddingIntentClassifier(okLike, { examples, minSimilarity: 0.5, minMargin: 0, okMinConfidence: 1.01 });
    const r = await clf.classify("trzęsę się, boję się", profile);
    expect(r.intent).toBe("unknown");
    const h = await classifyIntent("trzęsę się, boję się", profile, clf);
    expect(h.intent).toBe("scared");
    expect(h.method).toBe("keywords");
  });
  it("bez modelu → słowa kluczowe", async () => {
    expect((await classifyIntent("zadzwoń do córki", profile, null)).intent).toBe("contact");
  });
});
