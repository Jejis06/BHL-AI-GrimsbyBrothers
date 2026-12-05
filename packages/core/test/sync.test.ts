import { describe, expect, it } from "vitest";
import { acceptServerProfile, createEvent, mergeEvents, mergePatientTasks, pairingPayload, parsePairingPayload, type Task } from "../src";
import { iso, profile } from "./helpers";

const NOW = iso("12:00");
const patientTask: Task = { id: "p1", title: "Apteka", placeId: "pharmacy", dueAt: iso("15:00"), source: "patient", status: "planned", createdAt: iso("11:00") };

describe("sync", () => {
  it("dopisuje zadania pacjenta, podbija wersję", () => {
    const r = mergePatientTasks(profile, [patientTask], NOW);
    expect(r.added).toEqual(["p1"]);
    expect(r.profile.version).toBe(profile.version + 1);
    expect(mergePatientTasks(r.profile, [patientTask], NOW).profile.version).toBe(r.profile.version);
  });
  it("zadanie opiekuna: tylko status", () => {
    const t2 = profile.tasks.find((t) => t.id === "t2")!;
    expect(mergePatientTasks(profile, [{ ...t2, status: "done" }], NOW).updated).toEqual(["t2"]);
    const r = mergePatientTasks(profile, [{ ...t2, title: "Hack" }], NOW);
    expect(r.rejected[0]?.id).toBe("t2");
    expect(r.profile).toBe(profile);
  });
  it("odrzuca nowe zadania nie-pacjenta i nieznane miejsca", () => {
    const r = mergePatientTasks(profile, [{ ...patientTask, id: "x", source: "caregiver" }, { ...patientTask, id: "y", placeId: "mars" }], NOW);
    expect(r.rejected.map((x) => x.id)).toEqual(["x", "y"]);
  });
  it("zdarzenia bez duplikatów, po czasie", () => {
    const a = createEvent("sync", { direction: "push", ok: true }, { now: iso("10:00"), id: "a" });
    const b = createEvent("sync", { direction: "push", ok: true }, { now: iso("09:00"), id: "b" });
    const r = mergeEvents([a], [a, b, b]);
    expect(r.added.map((e) => e.id)).toEqual(["b"]);
    expect(r.events.map((e) => e.id)).toEqual(["b", "a"]);
  });
  it("telefon przyjmuje nowszy profil opiekuna, zachowując niewysłane zadania pacjenta", () => {
    const local = { ...profile, tasks: [...profile.tasks, patientTask] };
    const server = { ...profile, version: profile.version + 3 };
    expect(acceptServerProfile(local, server).tasks.map((t) => t.id)).toContain("p1");
    expect(acceptServerProfile({ ...local, version: 99 }, server).version).toBe(99);
  });
  it("QR parowania", () => {
    expect(parsePairingPayload(pairingPayload("http://192.168.1.10:8787", "abc"))).toMatchObject({ url: "http://192.168.1.10:8787", token: "abc" });
    expect(parsePairingPayload("nie json")).toBeNull();
  });
});
