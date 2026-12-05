// Wykrywanie miejsc i ranking Tropiciela na syntetycznej historii 14 dni (data/history).
import { describe, expect, it } from "vitest";
import raw from "../../../data/history/jan-kowalski.events.jsonl?raw";
import { learnPlaces, rankLikelyLocations, suggestPlaces, type LocationSample } from "../src";
import { profile } from "./helpers";

const samples: LocationSample[] = raw
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as { type: string; ts: string; payload: { lat: number; lng: number } })
  .filter((e) => e.type === "location_sample")
  .map((e) => ({ lat: e.payload.lat, lng: e.payload.lng, ts: e.ts }));

describe("historia 14 dni", () => {
  const learned = learnPlaces(samples, profile);
  it("wykrywa miejsca z profilu i nowe miejsce (ławka przy kawiarni)", () => {
    const matched = new Set(learned.map((l) => l.matchedPlaceId).filter(Boolean));
    for (const id of ["home", "park", "church", "ewa-home", "market"]) expect(matched.has(id)).toBe(true);
    const fresh = suggestPlaces(learned);
    expect(fresh.length).toBeGreaterThanOrEqual(1);
    const cafe = learned.find((l) => !l.matchedPlaceId)!;
    expect(cafe.visits).toBeGreaterThanOrEqual(3);
    expect(cafe.hours[14]! + cafe.hours[15]!).toBeGreaterThanOrEqual(3);
  });
  it("Tropiciel: w piątek ok. 15:10 (bez zadań) wysoko jest ławka przy kawiarni z historii", () => {
    const last = samples.filter((s) => s.ts < "2026-12-04T14:50:00+01:00").at(-1)!;
    const r = rankLikelyLocations({ profile, now: "2026-12-04T15:10:00+01:00", lastKnown: last, learned });
    const top3 = r.slice(0, 3).map((x) => x.id);
    expect(top3.some((id) => id.startsWith("lp_"))).toBe(true);
  });
});

describe("narzędzia opiekuna", async () => {
  const { caregiverTools, createEvent } = await import("../src");
  const events = raw.trim().split("\n").map((l) => JSON.parse(l));
  it("gdzie_jest wołane z góry dla pytania „gdzie może być tata?”, raport dla policji ma tekst", () => {
    const tools = caregiverTools({ profile, events }, "Gdzie może być tata?");
    expect(tools.find((t) => t.spec.name === "gdzie_jest")!.prefetchArgs).toEqual({});
    expect(tools.find((t) => t.spec.name === "raport_dla_policji")!.prefetchArgs).toBeNull();
    const ctx = { profile, context: { now: "2026-12-05T15:10:00+01:00" } };
    const where = tools.find((t) => t.spec.name === "gdzie_jest")!.run({}, ctx) as { data: { ranked: unknown[] } };
    expect(where.data.ranked.length).toBeGreaterThan(2);
    const rep = tools.find((t) => t.spec.name === "raport_dla_policji")!.run({}, ctx) as { data: { text: string } };
    expect(rep.data.text).toContain("ZGŁOSZENIE ZAGINIĘCIA");
    void createEvent;
  });
});

describe("strażnik liczb Tropiciela", async () => {
  const { percentagesMatch, searchSummary } = await import("../src");
  const ranked = [{ label: "Kościół", probability: 0.42, reasons: ["nawyk"] }, { label: "Bazarek", probability: 0.31, reasons: ["zadanie"] }];
  it("akceptuje procenty z rankingu, odrzuca wymyślone", () => {
    expect(percentagesMatch("Kościół 42%, bazarek 31 %", ranked)).toBe(true);
    expect(percentagesMatch("Kościół 70%", ranked)).toBe(false);
    expect(searchSummary(ranked)).toContain("1) Kościół — 42%");
  });
  it("demo: niedziela 10:40 po nocy w domu → kościół (msza 10:00) na górze, dom nie prowadzi", () => {
    const events = raw.trim().split("\n").map((l) => JSON.parse(l));
    const learned = learnPlaces(samples, profile);
    const last = samples.at(-1)!;
    const r = rankLikelyLocations({ profile, now: "2026-12-06T10:40:00+01:00", lastKnown: last, learned });
    expect(r[0]!.placeId).toBe("church");
    expect(r[0]!.placeId).not.toBe("home");
    void events;
  });
});
