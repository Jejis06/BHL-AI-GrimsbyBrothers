import { describe, expect, it } from "vitest";
import { MockProvider, dateFromText, normalizeTaskDates, runAgentTurn, timesFromText } from "../src";
import { profile } from "./helpers";

// sobota 5.12.2026, 19:00
const NOW = "2026-12-05T19:00:00+01:00";

describe("dateFromText", () => {
  it("dni względne i dni tygodnia", () => {
    expect(dateFromText("dodaj wizytę jutro o 10", NOW)).toBe("2026-12-06");
    expect(dateFromText("pojutrze", NOW)).toBe("2026-12-07");
    expect(dateFromText("dziś wieczorem", NOW)).toBe("2026-12-05");
    expect(dateFromText("Dodaj wizytę u dr Nowak w czwartek 10:00", NOW)).toBe("2026-12-10");
    expect(dateFromText("w poniedziałek", NOW)).toBe("2026-12-07");
    expect(dateFromText("w środę", NOW)).toBe("2026-12-09");
    expect(dateFromText("w niedzielę", NOW)).toBe("2026-12-06");
  });
  it("ten sam dzień tygodnia: dziś, jeśli godzina jeszcze przed nami, inaczej za tydzień", () => {
    expect(dateFromText("w sobotę o 20", NOW)).toBe("2026-12-05");
    expect(dateFromText("w sobotę o 9", NOW)).toBe("2026-12-12");
  });
  it("daty liczbowe i słowne", () => {
    expect(dateFromText("10.12 o 9", NOW)).toBe("2026-12-10");
    expect(dateFromText("15 grudnia", NOW)).toBe("2026-12-15");
    expect(dateFromText("3 stycznia", NOW)).toBe("2027-01-03");
    expect(dateFromText("kup chleb", NOW)).toBeNull();
  });
});

describe("timesFromText", () => {
  it("godziny z „o”, z dwukropkiem, po południu; bez fałszywych liczb", () => {
    expect(timesFromText("w czwartek 10:00")).toEqual(["10:00"]);
    expect(timesFromText("o 11")).toEqual(["11:00"]);
    expect(timesFromText("o 9.30")).toEqual(["09:30"]);
    expect(timesFromText("o 3 po południu")).toEqual(["15:00"]);
    expect(timesFromText("mam 3 sprawy")).toEqual([]);
    expect(timesFromText("10.12 o 9")).toEqual(["09:00"]);
  });
});

describe("normalizeTaskDates", () => {
  it("poprawia dzień tygodnia pomylony przez model (zgłoszone z testu w IDE)", () => {
    const a = [{ type: "create_task", args: { title: "Wizyta u dr Nowak", dueAt: "2026-12-14T10:00:00+01:00", placeId: "clinic" } }];
    expect(normalizeTaskDates(a, "Dodaj wizytę u dr Nowak w czwartek 10:00", NOW)).toEqual([
      { type: "create_task", args: { title: "Wizyta u dr Nowak", dueAt: "2026-12-10T10:00:00+01:00", placeId: "clinic" } },
    ]);
  });
  it("bez wskazania dnia zostawia datę modelu (chyba że jest domyślna)", () => {
    const a = [{ type: "create_task", args: { title: "X", dueAt: "2026-12-08T12:00:00+01:00" } }];
    expect(normalizeTaskDates(a, "dodaj X", NOW)).toEqual(a);
    expect((normalizeTaskDates(a, "o 12 X", NOW, "2026-12-05")[0] as any).args.dueAt).toBe("2026-12-05T12:00:00+01:00");
  });
  it("w pełnej turze agenta", async () => {
    const provider = new MockProvider({
      replies: [JSON.stringify({ say: "Zapisuję.", citations: [], actions: [{ type: "create_task", args: { title: "Wizyta", dueAt: "2026-12-14T10:00:00+01:00", placeId: "clinic" } }] })],
    });
    const r = await runAgentTurn(provider, profile, { now: NOW }, [], "Dodaj wizytę u dr Nowak w czwartek 10:00", { toolStrategy: "prefetch", actor: "caregiver" });
    expect(r.response.actions[0]).toMatchObject({ args: { dueAt: "2026-12-10T10:00:00+01:00" } });
  });
});

describe("cytowania dziennika", () => {
  it("odpowiedź o dzienniku cytuje log.events, nie gołe profile.places", async () => {
    const { sanitizeCitations } = await import("../src");
    const used = new Set(["log.events", "profile.places", "profile.identity"]);
    expect(sanitizeCitations(["profile.places"], used, profile, "W dzienniku nie ma dziś alarmów.", "prefetch")).toEqual(["log.events"]);
  });
});

describe("dziennik w trybie prefetch", () => {
  it("pytanie o alarmy → get_event_log wołany z góry", async () => {
    const { createEvent } = await import("../src");
    const log = [createEvent("trigger_fired", { trigger: "T4_night", reason: "poza domem w nocy" }, { now: "2026-12-05T02:00:00+01:00" })];
    const provider = new MockProvider({ replies: [JSON.stringify({ say: "O 2:00 był alarm nocny.", citations: [], actions: [] })] });
    const r = await runAgentTurn(provider, profile, { now: NOW }, [], "Pokaż dziennik alarmów z dziś", { toolStrategy: "prefetch", eventLog: log });
    expect(r.toolCalls.some((t) => t.name === "get_event_log")).toBe(true);
    expect(r.response.citations[0]).toMatch(/^log\.events\[/);
  });
});
