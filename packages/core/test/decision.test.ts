import { describe, expect, it } from "vitest";
import {
  LLM_DECISION_JSON_SCHEMA,
  LLM_DECISION_LOOSE_JSON_SCHEMA,
  MockProvider,
  buildDecisionPrompt,
  guardDecision,
  initialEscalationState,
  nextEscalation,
  parseLLMDecision,
  requestDecision,
  transitionTo,
  type ChatRequest,
  type ChatResponse,
  type DecisionContext,
  type DecisionProposal,
  type EscalationInput,
  type EscalationState,
  type Event,
  type RawLLMDecision,
  type TriggerFiring,
} from "../src";
import { iso, profile } from "./helpers";

const t2: TriggerFiring = { trigger: "T2_moving_away", firedAt: iso("10:00"), reason: "oddala się", taskId: "t1", placeId: "market", suggestedLevel: 1 };
const t4: TriggerFiring = { trigger: "T4_night", firedAt: iso("23:10"), reason: "wyjście z domu w nocy", placeId: "home", suggestedLevel: 1 };

const atL1 = (): EscalationState =>
  nextEscalation(initialEscalationState(iso("09:00")), { type: "trigger", firing: t2, now: iso("10:00") }, profile).state;
const atL3Online = (): EscalationState => {
  const s = transitionTo(atL1(), 3, "test", profile, iso("10:01"));
  return { ...s.state, network: "online" };
};

const proposal = (d: Partial<RawLLMDecision> = {}): DecisionProposal => ({
  provider: "local",
  model: "bielik-test",
  latencyMs: 800,
  decision: { distress: false, nextLevel: 1, actions: [], say: "", confidence: 0.9, reason: "test", citations: [], ...d },
});

const types = (events: Event[]) => events.map((e) => e.type);
const strip = (events: Event[]) => events.map((e) => ({ type: e.type, payload: e.payload }));

describe("guardDecision — LLM proponuje, kod decyduje", () => {
  it("null proposal = baza deterministyczna (bez dodatkowych zdarzeń)", () => {
    const input: EscalationInput = { type: "answer", answer: "forgot", now: iso("10:01") };
    const base = nextEscalation(atL1(), input, profile);
    const g = guardDecision(atL1(), input, null, profile, iso("10:01"));
    expect(g.accepted).toBe(false);
    expect(g.transition.state).toEqual(base.state);
    expect(g.transition.effects).toEqual(base.effects);
    expect(strip(g.transition.events)).toEqual(strip(base.events));
    expect(g.say).toBe(g.base.effects.find((e) => e.type === "speak")?.text);
  });

  it("confidence < 0.5 → baza + decision_rejected", () => {
    const input: EscalationInput = { type: "answer", answer: "forgot", now: iso("10:01") };
    const g = guardDecision(atL1(), input, proposal({ nextLevel: 4, confidence: 0.3 }), profile, iso("10:01"));
    expect(g.accepted).toBe(false);
    expect(g.transition.state.level).toBe(2);
    expect(types(g.transition.events)).toEqual(["escalation_level", "decision_proposed", "decision_rejected"]);
    expect(g.transition.events.at(-1)!.payload).toMatchObject({ provider: "local", latencyMs: 800, baseLevel: 2 });
  });

  it("distress podnosi do L3 (kontakt z opiekunem) mimo propozycji niższego poziomu", () => {
    const input: EscalationInput = { type: "answer", answer: "forgot", now: iso("10:01") };
    const g = guardDecision(atL1(), input, proposal({ distress: true, nextLevel: 2, confidence: 0.6 }), profile, iso("10:01"));
    expect(g.accepted).toBe(true);
    expect(g.base.state.level).toBe(2);
    expect(g.transition.state.level).toBe(3);
    expect(g.transition.effects).toContainEqual({ type: "contact_caregiver", contactId: "anna" });
    expect(g.transition.events[0]).toMatchObject({ type: "escalation_level", payload: { from: 1, to: 3 } });
    expect(types(g.transition.events)).toContain("decision_accepted");
  });

  it("model może podnieść poziom ponad bazę (np. od razu karta ICE)", () => {
    const input: EscalationInput = { type: "trigger", firing: t2, now: iso("10:00") };
    const g = guardDecision(initialEscalationState(iso("09:00")), input, proposal({ nextLevel: 4 }), profile, iso("10:00"));
    expect(g.transition.state.level).toBe(4);
    expect(g.transition.effects).toContainEqual({ type: "show_ice_card" });
  });

  it("próba wyciszenia alarmu nocnego T4 jest odrzucona", () => {
    const input: EscalationInput = { type: "trigger", firing: t4, now: iso("23:10") };
    const g = guardDecision(
      initialEscalationState(iso("22:00")),
      input,
      proposal({ nextLevel: 0, confidence: 0.99, actions: [{ type: "snooze_monitoring", args: { minutes: 60 } }] }),
      profile,
      iso("23:10"),
    );
    expect(g.accepted).toBe(false);
    expect(g.rejectedReason).toMatch(/T4/);
    expect(g.transition.state).toMatchObject({ level: 1, trigger: "T4_night" });
    expect(g.transition.effects.some((e) => e.type === "snooze")).toBe(false);
  });

  it("T4: snooze odrzucony także, gdy poziom zgodny z bazą", () => {
    const night = nextEscalation(initialEscalationState(iso("22:00")), { type: "trigger", firing: t4, now: iso("23:10") }, profile).state;
    const input: EscalationInput = { type: "answer", answer: "forgot", now: iso("23:11") };
    const g = guardDecision(night, input, proposal({ nextLevel: 2, actions: [{ type: "snooze_monitoring", args: { minutes: 10 } }] }), profile, iso("23:11"));
    expect(g.transition.state.level).toBe(2);
    expect(g.rejectedActions).toHaveLength(1);
    expect(g.transition.effects.some((e) => e.type === "snooze")).toBe(false);
  });

  it("obniżenie o 2 poziomy jest odrzucone", () => {
    const input: EscalationInput = { type: "answer", answer: "confused", now: iso("10:01") };
    const g = guardDecision(atL1(), input, proposal({ nextLevel: 1, confidence: 0.95 }), profile, iso("10:01"));
    expect(g.base.state.level).toBe(3);
    expect(g.accepted).toBe(false);
    expect(g.rejectedReason).toMatch(/najwyżej o 1/);
    expect(g.transition.state.level).toBe(3);
  });

  it("obniżenie o 1 po odpowiedzi pacjenta i z pewnością ≥ 0.7 jest przyjęte", () => {
    const input: EscalationInput = { type: "answer", answer: "confused", now: iso("10:01") };
    const g = guardDecision(atL1(), input, proposal({ nextLevel: 2, confidence: 0.8, answerClass: "forgot" }), profile, iso("10:01"));
    expect(g.accepted).toBe(true);
    expect(g.transition.state.level).toBe(2);
    expect(g.transition.effects).toContainEqual({ type: "suggest_route_home" });
    expect(g.notes.join(" ")).toMatch(/forgot/);
  });

  it("obniżenie z ciszy (tick) albo z niską pewnością jest odrzucone", () => {
    const tick: EscalationInput = { type: "tick", now: iso("10:04") };
    const fromSilence = guardDecision(atL1(), tick, proposal({ nextLevel: 1, confidence: 0.95 }), profile, iso("10:04"));
    expect(fromSilence.base.state.level).toBe(2);
    expect(fromSilence.accepted).toBe(false);
    expect(fromSilence.transition.state.level).toBe(2);

    const answer: EscalationInput = { type: "answer", answer: "confused", now: iso("10:01") };
    const unsure = guardDecision(atL1(), answer, proposal({ nextLevel: 2, confidence: 0.6 }), profile, iso("10:01"));
    expect(unsure.accepted).toBe(false);
    expect(unsure.transition.state.level).toBe(3);
  });

  it("snooze_monitoring przycięty do thresholds.snoozeMin", () => {
    const input: EscalationInput = { type: "answer", answer: "remembers", now: iso("10:01") };
    const g = guardDecision(
      atL1(),
      input,
      proposal({ nextLevel: 0, actions: [{ type: "snooze_monitoring", args: { minutes: 120 } }] }),
      profile,
      iso("10:01"),
    );
    expect(g.accepted).toBe(true);
    expect(g.transition.state.level).toBe(0);
    const snoozes = g.transition.effects.filter((e) => e.type === "snooze");
    expect(snoozes).toEqual([{ type: "snooze", minutes: profile.preferences.thresholds.snoozeMin }]);
    expect(g.notes.join(" ")).toMatch(/przycięty z 120 do 30/);
  });

  it("nieznana akcja odrzucona i zalogowana; akcja z potwierdzeniem trafia do confirmations, nie do efektów", () => {
    const input: EscalationInput = { type: "answer", answer: "forgot", now: iso("10:01") };
    const g = guardDecision(
      atL1(),
      input,
      proposal({
        nextLevel: 2,
        actions: [
          { type: "delete_profile", args: {} },
          { type: "call_contact", args: { contactId: "nobody" } },
          { type: "call_contact", args: { contactId: "anna" } },
        ],
      }),
      profile,
      iso("10:01"),
    );
    expect(g.accepted).toBe(true);
    expect(g.rejectedActions.map((r) => (r.action as { type: string }).type)).toEqual(["delete_profile", "call_contact"]);
    expect(g.confirmations).toEqual([{ type: "call_contact", args: { contactId: "anna" } }]);
    expect(g.transition.effects.some((e) => e.type === "contact_caregiver")).toBe(false);
    expect(types(g.transition.events).filter((t) => t === "action_rejected")).toHaveLength(2);
    expect(g.transition.events.find((e) => e.type === "action_proposed")!.payload).toMatchObject({ requiresConfirmation: true });
  });

  it("brak sieci na L3 → L4 mimo propozycji L1", () => {
    const input: EscalationInput = { type: "network", online: false, now: iso("10:05") };
    const g = guardDecision(atL3Online(), input, proposal({ nextLevel: 1, confidence: 0.99 }), profile, iso("10:05"));
    expect(g.base.state.level).toBe(4);
    expect(g.accepted).toBe(false);
    expect(g.transition.state.level).toBe(4);
    expect(g.transition.effects).toContainEqual({ type: "show_ice_card" });
  });

  it("brak sieci na L3 → L4: nawet obniżenie o 1 jest zakazane", () => {
    const input: EscalationInput = { type: "network", online: false, now: iso("10:05") };
    const g = guardDecision(atL3Online(), input, proposal({ nextLevel: 3, confidence: 0.99 }), profile, iso("10:05"));
    expect(g.rejectedReason).toMatch(/brak sieci/);
    expect(g.transition.state.level).toBe(4);
  });

  it("say z faktem bez cytowania → szablon; z cytowaniem → tekst modelu", () => {
    const input: EscalationInput = { type: "answer", answer: "forgot", now: iso("10:01") };
    const say = "Panie Janie, zadzwonię do Anny.";
    const bad = guardDecision(atL1(), input, proposal({ nextLevel: 2, say }), profile, iso("10:01"));
    expect(bad.sayFromModel).toBe(false);
    expect(bad.say).toBe(bad.base.effects.find((e) => e.type === "speak")?.text);
    expect(bad.notes.join(" ")).toMatch(/say odrzucone/);

    const good = guardDecision(atL1(), input, proposal({ nextLevel: 2, say, citations: ["profile.contacts[anna]"] }), profile, iso("10:01"));
    expect(good.sayFromModel).toBe(true);
    expect(good.say).toBe(say);
    expect(good.citations).toEqual(["profile.contacts[anna]"]);
    expect(good.transition.effects).toContainEqual({ type: "speak", text: say });
  });

  it("zmyślone źródło w citations → szablon", () => {
    const input: EscalationInput = { type: "answer", answer: "forgot", now: iso("10:01") };
    const g = guardDecision(atL1(), input, proposal({ nextLevel: 2, say: "Pomogę Panu.", citations: ["profile.tasks[t99]"] }), profile, iso("10:01"));
    expect(g.sayFromModel).toBe(false);
  });
});

// ---------- requestDecision ----------

const ctx = (): DecisionContext => ({
  profile,
  state: atL1(),
  input: { type: "answer", answer: "forgot", now: iso("10:01") },
  context: { now: iso("10:01"), network: "online" },
  answerText: "Nie wiem, gdzie idę",
});

const validJson = JSON.stringify({
  answerClass: "forgot",
  distress: false,
  nextLevel: 2,
  actions: [],
  say: "Pomogę Panu.",
  confidence: 0.8,
  reason: "nie pamięta celu",
  citations: [],
});

class HangingProvider extends MockProvider {
  override chat(_req: ChatRequest): Promise<ChatResponse> {
    return new Promise<ChatResponse>(() => {});
  }
}

describe("requestDecision", () => {
  it("poprawny JSON → propozycja z metadanymi; prompt z luźnym schematem", async () => {
    const provider = new MockProvider({ id: "local", replies: [{ text: validJson, latencyMs: 1200 }], model: "bielik" });
    const events: Event[] = [];
    const p = await requestDecision(provider, ctx(), { timeoutMs: 1000, onEvent: (e) => events.push(e) });
    expect(p).toMatchObject({ provider: "local", model: "bielik", latencyMs: 1200, decision: { nextLevel: 2, answerClass: "forgot" } });
    expect(provider.calls[0]!.jsonSchema).toEqual(LLM_DECISION_LOOSE_JSON_SCHEMA);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "llm_call", payload: { ok: true, purpose: "decision" } });
  });

  it("strictSchema → pełny schemat z unią akcji", async () => {
    const provider = new MockProvider({ replies: [validJson] });
    await requestDecision(provider, ctx(), { timeoutMs: 1000, strictSchema: true });
    expect(provider.calls[0]!.jsonSchema).toEqual(LLM_DECISION_JSON_SCHEMA);
  });

  it("timeout → null (nie rzuca)", async () => {
    const events: Event[] = [];
    const p = await requestDecision(new HangingProvider(), ctx(), { timeoutMs: 20, onEvent: (e) => events.push(e) });
    expect(p).toBeNull();
    expect(events[0]!.payload).toMatchObject({ ok: false, error: "timeout" });
  });

  it("zły JSON → null", async () => {
    expect(await requestDecision(new MockProvider({ replies: ["to nie jest json"] }), ctx(), { timeoutMs: 1000 })).toBeNull();
    expect(await requestDecision(new MockProvider({ replies: ['{"say":"brak pól kontrolnych"}'] }), ctx(), { timeoutMs: 1000 })).toBeNull();
  });

  it("model niegotowy albo błąd providera → null", async () => {
    expect(await requestDecision(new MockProvider({ isReady: false }), ctx(), { timeoutMs: 1000 })).toBeNull();
    class Throwing extends MockProvider {
      override async chat(): Promise<ChatResponse> {
        throw new Error("llama.rn crash");
      }
    }
    expect(await requestDecision(new Throwing(), ctx(), { timeoutMs: 1000 })).toBeNull();
  });

  it("end-to-end: requestDecision → guardDecision", async () => {
    const c = ctx();
    const p = await requestDecision(new MockProvider({ replies: [validJson] }), c, { timeoutMs: 1000 });
    const g = guardDecision(c.state, c.input, p, profile, iso("10:01"));
    expect(g.accepted).toBe(true);
    expect(g.transition.state.level).toBe(2);
    expect(g.say).toBe("Pomogę Panu.");
  });
});

describe("buildDecisionPrompt / parseLLMDecision", () => {
  it("prompt zawiera stan drabiny, propozycję kodu, odpowiedź pacjenta i dane ze źródłami", () => {
    const [system, user] = buildDecisionPrompt(ctx());
    expect(system!.role).toBe("system");
    expect(system!.content).toContain("Panie Janie");
    expect(user!.content).toContain("Kod proponuje: L2");
    expect(user!.content).toContain("teraz L1");
    expect(user!.content).toContain("Nie wiem, gdzie idę");
    expect(user!.content).toContain("[profile.contacts[anna]]");
    expect(user!.content).toContain("[profile.tasks[t1]]");
    expect(system!.content.length + user!.content.length).toBeLessThan(3000);
  });

  it("parseLLMDecision toleruje ```json i liczbę jako string", () => {
    const d = parseLLMDecision('```json\n{"distress":false,"nextLevel":"2","confidence":0.7,"say":" Dobrze. "}\n```');
    expect(d).toMatchObject({ nextLevel: 2, say: "Dobrze.", actions: [], citations: [] });
    expect(parseLLMDecision('{"distress":false,"nextLevel":7,"confidence":0.7}')).toBeNull();
  });
});
