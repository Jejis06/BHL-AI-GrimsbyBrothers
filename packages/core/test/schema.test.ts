import { describe, expect, it } from "vitest";
import raw from "../../../data/profiles/jan-kowalski.json";
import { EventSchema, ProfileSchema, createEvent, parseProfile, safeParseProfile } from "../src";

describe("ProfileSchema", () => {
  it("parsuje syntetyczny profil z data/", () => {
    const p = parseProfile(raw);
    expect(p.identity.firstName).toBe("Jan");
    expect(p.contacts.map((c) => c.relation)).toEqual(["córka", "syn", "koleżanka"]);
    expect(p.routines).toHaveLength(3);
    expect(p.tasks).toHaveLength(3);
    expect(p.places.find((x) => x.kind === "clinic")?.description).toContain("zielonym szyldem");
  });

  it("uzupełnia domyślne progi", () => {
    const copy = JSON.parse(JSON.stringify(raw)) as Record<string, any>;
    copy.preferences.thresholds = {};
    const p = parseProfile(copy);
    expect(p.preferences.thresholds).toEqual({ unknownPlaceMin: 15, movingAwayMin: 10, lateMin: 30, snoozeMin: 30 });
  });

  it("odrzuca zadanie z nieznanym miejscem", () => {
    const copy = JSON.parse(JSON.stringify(raw)) as Record<string, any>;
    copy.tasks[0].placeId = "nie-ma";
    expect(safeParseProfile(copy).success).toBe(false);
  });

  it("odrzuca profil bez domu i złą godzinę", () => {
    const copy = JSON.parse(JSON.stringify(raw)) as Record<string, any>;
    copy.places = copy.places.filter((p: { kind: string }) => p.kind !== "home");
    copy.routines = [];
    copy.tasks = [];
    expect(ProfileSchema.safeParse(copy).success).toBe(false);
    const copy2 = JSON.parse(JSON.stringify(raw)) as Record<string, any>;
    copy2.routines[0].time = "25:00";
    expect(ProfileSchema.safeParse(copy2).success).toBe(false);
  });
});

describe("createEvent", () => {
  it("tworzy poprawne zdarzenie", () => {
    const e = createEvent("trigger_fired", { trigger: "T1_unknown_place", reason: "test" }, { now: "2026-12-06T10:00:00+01:00" });
    expect(EventSchema.parse(e)).toEqual(e);
    expect(e.id).toMatch(/^ev_/);
  });
});
