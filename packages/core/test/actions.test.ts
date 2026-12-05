import { describe, expect, it } from "vitest";
import { applyAction, confirmationPrompt, describeWhen, isProfileWriteAction, validateAction } from "../src";
import { clone, iso, profile } from "./helpers";

const NOW = iso("09:00");

describe("validateAction", () => {
  it("odrzuca akcję spoza whitelisty", () => {
    const v = validateAction({ type: "delete_profile", args: {} }, profile);
    expect(v.ok).toBe(false);
  });

  it("przyjmuje poprawne create_task i wymaga potwierdzenia", () => {
    const v = validateAction({ type: "create_task", args: { title: "Apteka", dueAt: iso("11:00"), placeId: "pharmacy" } }, profile, { now: NOW });
    expect(v).toMatchObject({ ok: true, requiresConfirmation: true });
  });

  it("odrzuca nieznane placeId", () => {
    const v = validateAction({ type: "create_task", args: { title: "X", dueAt: iso("11:00"), placeId: "mars" } }, profile);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors.join()).toContain("mars");
  });

  it("odrzuca dueAt w przeszłości (z tolerancją 5 min)", () => {
    expect(validateAction({ type: "create_task", args: { title: "X", dueAt: iso("08:00") } }, profile, { now: NOW }).ok).toBe(false);
    expect(validateAction({ type: "create_task", args: { title: "X", dueAt: iso("08:57") } }, profile, { now: NOW }).ok).toBe(true);
  });

  it("pacjent nie zmienia zadań opiekuna, opiekun może", () => {
    const a = { type: "update_task_status", args: { taskId: "t2", status: "cancelled" } };
    expect(validateAction(a, profile, { actor: "patient" }).ok).toBe(false);
    expect(validateAction(a, profile, { actor: "caregiver" }).ok).toBe(true);
    expect(validateAction({ type: "update_task_status", args: { taskId: "t1", status: "done" } }, profile, { actor: "patient" }).ok).toBe(true);
  });

  it("odrzuca nieznane zadanie i kontakt", () => {
    expect(validateAction({ type: "update_task_status", args: { taskId: "nope", status: "done" } }, profile).ok).toBe(false);
    expect(validateAction({ type: "call_contact", args: { contactId: "nope" } }, profile).ok).toBe(false);
    expect(validateAction({ type: "call_contact", args: { contactId: "anna" } }, profile)).toMatchObject({ ok: true, requiresConfirmation: true });
  });

  it("add_detour do znanego miejsca bez potwierdzenia, do nieznanego z potwierdzeniem", () => {
    expect(validateAction({ type: "add_detour", args: { placeId: "ewa-home" } }, profile)).toMatchObject({ ok: true, requiresConfirmation: false });
    expect(validateAction({ type: "add_detour", args: { address: "ul. Wiejska 1" } }, profile)).toMatchObject({ ok: true, requiresConfirmation: true });
    expect(validateAction({ type: "add_detour", args: { placeId: "mars" } }, profile).ok).toBe(false);
  });
});

describe("applyAction", () => {
  it("create_task: nowy profil, version+1, źródło = aktor, oryginał bez zmian", () => {
    const p = clone();
    const r = applyAction(p, { type: "create_task", args: { title: "Apteka", dueAt: iso("11:00"), placeId: "pharmacy" } }, { now: NOW, actor: "patient", taskId: "t9" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.changed).toBe(true);
    expect(r.profile.version).toBe(p.version + 1);
    expect(r.profile.updatedAt).toBe(NOW);
    expect(r.profile.tasks.at(-1)).toMatchObject({ id: "t9", source: "patient", status: "planned", createdAt: NOW });
    expect(p.tasks).toHaveLength(3);
    expect(r.events[0]?.type).toBe("action_confirmed");
  });

  it("update_task_status zmienia status", () => {
    const r = applyAction(profile, { type: "update_task_status", args: { taskId: "t1", status: "done" } }, { now: NOW, actor: "patient" });
    expect(r.ok && r.profile.tasks.find((t) => t.id === "t1")?.status).toBe("done");
  });

  it("niedozwolony zapis → błąd + action_rejected", () => {
    const r = applyAction(profile, { type: "update_task_status", args: { taskId: "t2", status: "done" } }, { now: NOW, actor: "patient" });
    expect(r.ok).toBe(false);
    expect(r.events[0]?.type).toBe("action_rejected");
  });

  it("akcja bez zapisu nie zmienia profilu", () => {
    const r = applyAction(profile, { type: "snooze_monitoring", args: { minutes: 30 } }, { now: NOW, actor: "patient" });
    expect(r.ok && r.changed).toBe(false);
    expect(r.ok && r.profile).toBe(profile);
    expect(isProfileWriteAction({ type: "snooze_monitoring", args: { minutes: 30 } })).toBe(false);
  });
});

describe("opisy", () => {
  it("describeWhen: dziś / jutro / dzień tygodnia", () => {
    expect(describeWhen(iso("11:00"), NOW)).toBe("dziś o 11:00");
    expect(describeWhen(iso("10:00", "2026-12-07"), NOW)).toBe("jutro o 10:00");
    expect(describeWhen(iso("10:00", "2026-12-10"), NOW)).toBe("czwartek 10.12 o 10:00");
  });
  it("confirmationPrompt czytany na głos", () => {
    const txt = confirmationPrompt(profile, { type: "create_task", args: { title: "Leki", dueAt: iso("11:00", "2026-12-07"), placeId: "pharmacy" } }, NOW);
    expect(txt).toBe("Zapisuję: Nowe zadanie: Leki, jutro o 11:00, Apteka przy Puławskiej. Zgadza się?");
  });
});
