import { describe, expect, it } from "vitest";
import raw from "../../../data/profiles/jan-kowalski.json";
import {
  AGENT_RESPONSE_JSON_SCHEMA,
  MockProvider,
  TOOL_DEFINITIONS,
  ToolError,
  buildSystemPrompt,
  executeTool,
  parseAgentResponse,
  parseGuidelinesMarkdown,
  parseProfile,
  validateAction,
  type ToolEnv,
} from "../src";

const profile = parseProfile(raw);
const env = (over: Partial<ToolEnv["context"]> = {}): ToolEnv => ({
  profile,
  context: { now: "2026-12-06T09:00:00+01:00", ...over },
});

describe("tools", () => {
  it("każde narzędzie ma JSON schema i opis", () => {
    expect(TOOL_DEFINITIONS).toHaveLength(7);
    for (const t of TOOL_DEFINITIONS) {
      expect(t.description.length).toBeGreaterThan(10);
      expect(t.parameters.type).toBe("object");
    }
  });

  it("get_identity liczy wiek i ma source", () => {
    const r = executeTool("get_identity", {}, env());
    expect(r.data).toMatchObject({ firstName: "Jan", age: 78 });
    expect(r.source).toContain("profile.identity");
  });

  it("get_today_plan: niedziela 6.12 = msza + bazarek, posortowane", () => {
    const r = executeTool("get_today_plan", {}, env()) as ReturnType<typeof import("../src").getTodayPlan>;
    expect(r.data.items.map((i) => i.id)).toEqual(["r2", "t1"]);
    expect(r.source).toEqual(["profile.routines[r2]", "profile.tasks[t1]"]);
    const mon = executeTool("get_today_plan", { date: "2026-12-07" }, env()) as typeof r;
    expect(mon.data.items.map((i) => i.id)).toEqual(["t2", "t3", "r1"]);
  });

  it("get_current_context: kierunek do celu i domu", () => {
    const r = executeTool("get_current_context", {}, env({ location: { lat: 52.2063, lng: 21.0097, ts: "2026-12-06T09:00:00+01:00" }, activeTaskId: "t2" })) as ReturnType<
      typeof import("../src").getCurrentContext
    >;
    expect(r.data.nearestPlace?.id).toBe("ewa-home");
    expect(r.data.target?.label).toBe("Przychodnia Zdrowie");
    expect(r.data.home?.nav?.direction).toBe("południe");
    expect(r.source).toContain("profile.tasks[t2]");
  });

  it("get_place po frazie bez polskich znaków", () => {
    const r = executeTool("get_place", { query: "przychodnia" }, env()) as ReturnType<typeof import("../src").getPlace>;
    expect(r.data.place?.id).toBe("clinic");
    const k = executeTool("get_place", { query: "kosciol" }, env()) as typeof r;
    expect(k.data.place?.id).toBe("church");
  });

  it("get_route_home bez lokalizacji zwraca adres, bez nawigacji", () => {
    const r = executeTool("get_route_home", {}, env()) as ReturnType<typeof import("../src").getRouteHome>;
    expect(r.data.address).toContain("Odyńca");
    expect(r.data.nav).toBeNull();
  });

  it("search_guidelines", () => {
    const guidelines = parseGuidelinesMarkdown("komunikacja.md", "# Krótkie zdania\nMów krótkimi zdaniami.\n# Spokój\nNie poprawiaj, uspokajaj.");
    const r = executeTool("search_guidelines", { query: "zdania" }, { ...env(), guidelines });
    expect(r.source).toEqual(["guidelines/komunikacja.md#Krótkie zdania"]);
  });

  it("nieznane narzędzie / złe argumenty → ToolError", () => {
    expect(() => executeTool("rm_rf", {}, env())).toThrow(ToolError);
    expect(() => executeTool("get_place", {}, env())).toThrow(ToolError);
  });
});

describe("actions", () => {
  it("validateAction: whitelist + potwierdzenia", () => {
    const ok = validateAction({ type: "create_task", args: { title: "Apteka", dueAt: "2026-12-07T11:00:00+01:00" } }, profile);
    expect(ok).toMatchObject({ ok: true, requiresConfirmation: true });
    expect(validateAction({ type: "snooze_monitoring", args: { minutes: 30 } }, profile)).toMatchObject({ ok: true, requiresConfirmation: false });
    expect(validateAction({ type: "add_detour", args: { placeId: "ewa-home" } }, profile)).toMatchObject({ ok: true, requiresConfirmation: false });
    expect(validateAction({ type: "add_detour", args: { address: "ul. Nieznana 1" } }, profile)).toMatchObject({ ok: true, requiresConfirmation: true });
    expect(validateAction({ type: "delete_profile", args: {} }, profile).ok).toBe(false);
    expect(validateAction({ type: "escalate", args: { level: 7, reason: "x" } }, profile).ok).toBe(false);
  });
});

describe("agent / llm / prompts", () => {
  it("MockProvider zwraca odpowiedź parsowalną jako AgentResponse", async () => {
    const mock = new MockProvider();
    const res = await mock.chat({ messages: [{ role: "user", content: "Kim jestem?" }], jsonSchema: AGENT_RESPONSE_JSON_SCHEMA });
    expect(parseAgentResponse(res.text).ok).toBe(true);
    expect(mock.calls).toHaveLength(1);
  });

  it("parseAgentResponse odrzuca akcje spoza whitelisty", () => {
    expect(parseAgentResponse('```json\n{"say":"Dobrze.","citations":[],"actions":[]}\n```').ok).toBe(true);
    // akcje spoza whitelisty są pomijane (nie wykonamy ich), reszta odpowiedzi zostaje
    const r = parseAgentResponse('{"say":"x","citations":[],"actions":[{"type":"hack","args":{}}]}');
    expect(r.ok && r.response.actions).toEqual([]);
    expect(parseAgentResponse('{"citations":[]}').ok).toBe(false);
  });

  it("buildSystemPrompt zawiera formę zwracania się i narzędzia", () => {
    const s = buildSystemPrompt(profile);
    expect(s).toContain("Panie Janie");
    expect(s).toContain("get_today_plan");
    expect(s).toContain("create_task");
  });
});
