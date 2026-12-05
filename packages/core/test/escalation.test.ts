import { describe, expect, it } from "vitest";
import { initialEscalationState, nextEscalation, type EscalationState, type TriggerFiring } from "../src";
import { iso, profile } from "./helpers";

const t2: TriggerFiring = { trigger: "T2_moving_away", firedAt: iso("10:00"), reason: "oddala się", taskId: "t2", placeId: "clinic", suggestedLevel: 1 };
const start = () => nextEscalation(initialEscalationState(iso("09:00")), { type: "trigger", firing: t2, now: iso("10:00") }, profile);

describe("drabina eskalacji (SPEC §6, §14)", () => {
  it("alarm → L1 z pytaniem i zdarzeniem w dzienniku", () => {
    const out = start();
    expect(out.state).toMatchObject({ level: 1, trigger: "T2_moving_away", taskId: "t2", placeId: "clinic", lastPromptAt: iso("10:00") });
    expect(out.effects).toEqual([{ type: "ask", text: "Panie Janie, czy pamięta Pan, dokąd Pan idzie?" }]);
    expect(out.events[0]).toMatchObject({ type: "escalation_level", payload: { from: 0, to: 1 } });
  });

  it("„Nie” (forgot) → L2: przypomnienie celu + droga do domu", () => {
    const out = nextEscalation(start().state, { type: "answer", answer: "forgot", now: iso("10:01") }, profile);
    expect(out.state.level).toBe(2);
    expect(out.effects).toContainEqual({ type: "remind", taskId: "t2", placeId: "clinic" });
    expect(out.effects).toContainEqual({ type: "suggest_route_home" });
  });

  it("remembers / changed_plan → L0 + snooze na snoozeMin", () => {
    for (const answer of ["remembers", "changed_plan"] as const) {
      const out = nextEscalation(start().state, { type: "answer", answer, now: iso("10:01") }, profile);
      expect(out.state.level).toBe(0);
      expect(out.state.trigger).toBeNull();
      expect(out.effects).toContainEqual({ type: "snooze", minutes: 30 });
    }
  });

  it("brak odpowiedzi: tick po timeoucie → poziom wyżej, aż do L4 (karta ICE)", () => {
    let s: EscalationState = start().state;
    s = nextEscalation(s, { type: "tick", now: iso("10:02") }, profile).state;
    expect(s.level).toBe(1); // jeszcze przed timeoutem (3 min)
    s = nextEscalation(s, { type: "tick", now: iso("10:03") }, profile).state;
    expect(s.level).toBe(2);
    const l3 = nextEscalation(s, { type: "tick", now: iso("10:08") }, profile);
    expect(l3.state.level).toBe(3);
    expect(l3.effects).toContainEqual({ type: "contact_caregiver", contactId: "anna" });
    const l4 = nextEscalation(l3.state, { type: "tick", now: iso("10:18") }, profile);
    expect(l4.state.level).toBe(4);
    expect(l4.effects).toContainEqual({ type: "show_ice_card" });
    expect(l4.effects.some((e) => e.type === "speak" && e.loud)).toBe(true);
    expect(nextEscalation(l4.state, { type: "tick", now: iso("11:00") }, profile).state.level).toBe(4);
  });

  it("confused → L3; dalsze oddalanie się na L2 → L3", () => {
    expect(nextEscalation(start().state, { type: "answer", answer: "confused", now: iso("10:01") }, profile).state.level).toBe(3);
    const l2 = nextEscalation(start().state, { type: "answer", answer: "forgot", now: iso("10:01") }, profile).state;
    expect(nextEscalation(l2, { type: "moving_away", now: iso("10:05") }, profile).state.level).toBe(3);
    expect(nextEscalation(start().state, { type: "moving_away", now: iso("10:05") }, profile).state.level).toBe(1);
  });

  it("brak sieci na L3 → L4, wiadomość do kolejki (blackout)", () => {
    const offline = nextEscalation(start().state, { type: "network", online: false, now: iso("10:00") }, profile).state;
    const out = nextEscalation(offline, { type: "answer", answer: "confused", now: iso("10:01") }, profile);
    expect(out.state.level).toBe(4);
    expect(out.effects.map((e) => e.type)).toEqual(expect.arrayContaining(["queue_message", "show_ice_card"]));
    expect(out.events.map((e) => e.payload.to)).toEqual([3, 4]);

    const l3 = nextEscalation(start().state, { type: "answer", answer: "confused", now: iso("10:01") }, profile).state;
    expect(nextEscalation(l3, { type: "network", online: false, now: iso("10:02") }, profile).state.level).toBe(4);
  });

  it("T5 nie zmienia poziomu, tylko zadaje pytanie poranne", () => {
    const out = nextEscalation(initialEscalationState(iso("08:00")), { type: "trigger", firing: { trigger: "T5_morning_checkin", firedAt: iso("08:30"), reason: "x", suggestedLevel: 0 }, now: iso("08:30") }, profile);
    expect(out.state.level).toBe(0);
    expect(out.effects).toEqual([{ type: "ask", text: "Dzień dobry, Panie Janie. Co Pan dziś planuje?" }]);
  });

  it("kolejny alarm na wyższym poziomie nie obniża drabiny; reset → L0", () => {
    const l2 = nextEscalation(start().state, { type: "answer", answer: "forgot", now: iso("10:01") }, profile).state;
    expect(nextEscalation(l2, { type: "trigger", firing: t2, now: iso("10:02") }, profile).state.level).toBe(2);
    expect(nextEscalation(l2, { type: "reset", now: iso("10:03") }, profile).state.level).toBe(0);
  });
});
