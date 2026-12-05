import { describe, expect, it } from "vitest";
import { checkLate, checkMorningCheckIn, checkMovingAway, checkNight, checkUnknownPlace, evaluateTriggers, type TriggerInput } from "../src";
import { at, iso, offset, profile } from "./helpers";

const base = (over: Partial<TriggerInput>): TriggerInput => ({ profile, now: iso("10:00"), location: null, recentLocations: [], ...over });

// punkt daleko od wszystkich miejsc (~1,2 km na południe od domu)
const lost = (m = 0) => offset("home", -1200 - m);

describe("T1 nieznane miejsce", () => {
  it("odpala po unknownPlaceMin poza znanymi miejscami", () => {
    const recent = [at("09:40", offset("home", 0)), at("09:44", lost()), at("09:50", lost(20))];
    const f = checkUnknownPlace(base({ now: iso("10:00"), location: at("10:00", lost(30)), recentLocations: recent }));
    expect(f?.trigger).toBe("T1_unknown_place");
    expect(f?.reason).toContain("16 min");
  });
  it("milczy przed progiem i gdy jest aktywne zadanie lub objazd", () => {
    const recent = [at("09:50", offset("home", 0)), at("09:52", lost())];
    expect(checkUnknownPlace(base({ location: at("10:00", lost()), recentLocations: recent }))).toBeNull();
    const longRecent = [at("09:30", lost())];
    expect(checkUnknownPlace(base({ location: at("10:00", lost()), recentLocations: longRecent, activeTaskId: "t1" }))).toBeNull();
    expect(checkUnknownPlace(base({ location: at("10:00", lost()), recentLocations: longRecent, detour: { placeId: "ewa-home" } }))).toBeNull();
  });
  it("milczy w znanym miejscu", () => {
    expect(checkUnknownPlace(base({ location: at("10:00", offset("park", 10)), recentLocations: [at("09:00", offset("park", 0))] }))).toBeNull();
  });
});

describe("T2 oddalanie się (SPEC §14: skręca w złą stronę)", () => {
  // aktywne zadanie t2 (przychodnia); pacjent idzie na południe, czyli od przychodni
  const walk = ["09:48", "09:51", "09:54", "09:57"].map((t, i) => at(t, offset("home", -100 * i)));
  it("odpala, gdy odległość do celu rośnie od movingAwayMin", () => {
    const f = checkMovingAway(base({ now: iso("10:00"), activeTaskId: "t2", location: at("10:00", offset("home", -400)), recentLocations: walk }));
    expect(f).toMatchObject({ trigger: "T2_moving_away", taskId: "t2", placeId: "clinic" });
  });
  it("milczy, gdy pacjent zbliża się do celu", () => {
    const towards = ["09:48", "09:52", "09:56"].map((t, i) => at(t, offset("home", 100 * i, -100 * i)));
    expect(checkMovingAway(base({ activeTaskId: "t2", location: at("10:00", offset("home", 300, -300)), recentLocations: towards }))).toBeNull();
  });
  it("objazd do Ewy przestawia cel (oddalanie liczone od mieszkania Ewy)", () => {
    // idzie na północ: od przychodni się oddala? nie — liczy się cel objazdu, do którego się zbliża
    const north = ["09:48", "09:52", "09:56"].map((t, i) => at(t, offset("home", 150 * i)));
    const input = base({ activeTaskId: "t2", detour: { placeId: "ewa-home" }, location: at("10:00", offset("home", 450)), recentLocations: north });
    expect(checkMovingAway(input)).toBeNull();
  });
  it("milczy po krótkim czasie", () => {
    const short = [at("09:56", offset("home", 0)), at("09:58", offset("home", -150))];
    expect(checkMovingAway(base({ activeTaskId: "t2", location: at("10:00", offset("home", -300)), recentLocations: short }))).toBeNull();
  });
});

describe("T3 spóźnienie", () => {
  it("odpala po dueAt + lateMin, gdy pacjenta nie ma u celu", () => {
    // t1: bazarek 11:30 (2026-12-06)
    const f = checkLate(base({ now: iso("12:05"), location: at("12:05", offset("home", 0)) }));
    expect(f).toMatchObject({ trigger: "T3_late", taskId: "t1", placeId: "market" });
  });
  it("milczy, gdy pacjent jest na miejscu, przed czasem lub bez lokalizacji", () => {
    expect(checkLate(base({ now: iso("12:05"), location: at("12:05", offset("market", 5)) }))).toBeNull();
    expect(checkLate(base({ now: iso("11:50"), location: at("11:50", offset("home", 0)) }))).toBeNull();
    expect(checkLate(base({ now: iso("12:05"), location: null }))).toBeNull();
  });
});

describe("T4 noc (SPEC §14)", () => {
  it("odpala poza domem w nocy", () => {
    const f = checkNight(base({ now: iso("23:30"), location: at("23:30", offset("home", -300)) }));
    expect(f).toMatchObject({ trigger: "T4_night", placeId: "home", suggestedLevel: 1 });
    const far = checkNight(base({ now: iso("02:00"), location: at("02:00", lost()) }));
    expect(far?.suggestedLevel).toBe(2);
  });
  it("milczy w domu i w dzień", () => {
    expect(checkNight(base({ now: iso("23:30"), location: at("23:30", offset("home", 10)) }))).toBeNull();
    expect(checkNight(base({ now: iso("14:00"), location: at("14:00", lost()) }))).toBeNull();
  });
});

describe("T5 poranny check-in", () => {
  it("odpala o morningCheckInTime, jedno ponowienie po 60 min, potem cisza", () => {
    expect(checkMorningCheckIn(base({ now: iso("08:00") }))).toBeNull();
    expect(checkMorningCheckIn(base({ now: iso("08:30") }))?.trigger).toBe("T5_morning_checkin");
    const shown = { shownAt: iso("08:30"), answeredAt: null, retried: false };
    expect(checkMorningCheckIn(base({ now: iso("09:00"), morningCheckIn: shown }))).toBeNull();
    expect(checkMorningCheckIn(base({ now: iso("09:31"), morningCheckIn: shown }))?.reason).toContain("ponowienie");
    expect(checkMorningCheckIn(base({ now: iso("10:45"), morningCheckIn: { ...shown, retried: true } }))).toBeNull();
    expect(checkMorningCheckIn(base({ now: iso("09:31"), morningCheckIn: { ...shown, answeredAt: iso("08:35") } }))).toBeNull();
  });
  it("wczorajszy stan nie blokuje dzisiejszego check-inu", () => {
    const y = { shownAt: iso("08:30", "2026-12-05"), answeredAt: iso("08:31", "2026-12-05"), retried: false };
    expect(checkMorningCheckIn(base({ now: iso("08:35"), morningCheckIn: y }))).not.toBeNull();
  });
});

describe("evaluateTriggers", () => {
  it("snooze wycisza T1–T4, ale nie T5", () => {
    const input = base({ now: iso("08:30"), location: at("08:30", lost()), recentLocations: [at("08:00", lost())] });
    expect(evaluateTriggers(input).map((f) => f.trigger)).toEqual(["T1_unknown_place", "T5_morning_checkin"]);
    expect(evaluateTriggers({ ...input, snoozedUntil: iso("09:00") }).map((f) => f.trigger)).toEqual(["T5_morning_checkin"]);
  });
});
