import { describe, expect, it } from "vitest";
import { MockProvider, ToolsUnsupportedError, classifyAnswerHeuristic, createEvent, parseAgentResponse, runAgentTurn, type AgentContext, type ChatRequest } from "../src";
import { iso, profile } from "./helpers";

const ctx: AgentContext = { now: iso("09:00") };
const j = (o: unknown) => JSON.stringify(o);

describe("runAgentTurn — native", () => {
  it("woła narzędzie, potem zwraca odpowiedź z cytowaniem i zdarzeniami", async () => {
    const provider = new MockProvider({
      replies: [
        { text: "", toolCalls: [{ id: "c1", name: "get_contacts", arguments: {} }] },
        j({ say: "Pana córka to Anna.", citations: [], actions: [] }),
      ],
    });
    const r = await runAgentTurn(provider, profile, ctx, [], "Kto jest moją córką?");
    expect(r.response.say).toBe("Pana córka to Anna.");
    expect(r.response.citations).toContain("profile.contacts[anna]");
    expect(r.strategy).toBe("native");
    expect(r.toolCalls).toHaveLength(1);
    expect(r.events.map((e) => e.type)).toEqual(["llm_call", "tool_call", "llm_call"]);
    expect(r.history).toHaveLength(2);
    // druga runda dostała wynik narzędzia
    expect(provider.calls[1]?.messages.some((m) => m.role === "tool" && m.content.includes("Anna"))).toBe(true);
  });

  it("maks. 3 rundy narzędzi, ostatnia z wymuszonym JSON schema", async () => {
    const provider = new MockProvider({
      replies: [(req: ChatRequest) => (req.jsonSchema ? j({ say: "Dobrze.", citations: [], actions: [] }) : { text: "", toolCalls: [{ id: "x", name: "get_identity", arguments: {} }] })],
    });
    const r = await runAgentTurn(provider, profile, ctx, [], "?");
    expect(provider.calls).toHaveLength(4);
    expect(provider.calls[3]?.jsonSchema).toBeDefined();
    expect(provider.calls[3]?.tools).toBeUndefined();
    expect(r.toolCalls).toHaveLength(3);
  });

  it("waliduje akcje: whitelist, profil, tryb; loguje proposed/rejected", async () => {
    const provider = new MockProvider({
      replies: [
        j({
          say: "Zapisuję wizytę.",
          citations: ["profile.places[clinic]", "profile.places[atlantyda]"],
          actions: [
            { type: "create_task", args: { title: "Wizyta", dueAt: iso("10:00", "2026-12-07"), placeId: "clinic" } },
            { type: "delete_everything", args: {} },
            { type: "update_task_status", args: { taskId: "t2", status: "cancelled" } },
          ],
        }),
      ],
    });
    const r = await runAgentTurn(provider, profile, ctx, [], "Dodaj wizytę w przychodni jutro o 10");
    expect(r.actions.map((a) => a.ok)).toEqual([true, false, false]);
    expect(r.response.actions).toHaveLength(1);
    expect(r.response.citations).toEqual(["profile.places[clinic]"]);
    expect(r.events.filter((e) => e.type === "action_proposed")).toHaveLength(1);
    expect(r.events.filter((e) => e.type === "action_rejected")).toHaveLength(2);
  });

  it("niepoprawny JSON → ponowna próba → szablon z telefonem do córki", async () => {
    const provider = new MockProvider({ replies: ["to nie jest json", "nadal nie"] });
    const r = await runAgentTurn(provider, profile, ctx, [], "Gdzie mieszkam?");
    expect(r.fallback).toBe(true);
    expect(r.response.say).toContain("Anna Kowalska");
    expect(r.response.citations).toEqual(["profile.contacts[anna]"]);
    expect(provider.calls).toHaveLength(2);
  });

  it("toleruje tekst wokół JSON i brak pól citations/actions", async () => {
    const provider = new MockProvider({ replies: ['Oto odpowiedź:\n```json\n{"say": "Jutro idzie Pan na bazarek."}\n```'] });
    const r = await runAgentTurn(provider, profile, ctx, [], "Co jutro?");
    expect(r.fallback).toBeUndefined();
    expect(r.response.say).toBe("Jutro idzie Pan na bazarek.");
    expect(r.response.citations).toContain("profile.places[market]");
  });
});

describe("runAgentTurn — prefetch", () => {
  it("ToolsUnsupportedError → kod sam woła narzędzia i wkleja wyniki", async () => {
    const provider = new MockProvider({
      replies: [
        (req: ChatRequest) => {
          if (req.tools) throw new ToolsUnsupportedError("bielik");
          return j({ say: "Nazywa się Pan Jan Kowalski.", citations: ["profile.identity"], actions: [] });
        },
      ],
    });
    const r = await runAgentTurn(provider, profile, ctx, [], "Jak się nazywam?");
    expect(r.strategy).toBe("prefetch");
    expect(r.toolCalls.map((t) => t.name)).toEqual(expect.arrayContaining(["get_identity", "get_contacts", "get_today_plan", "get_route_home"]));
    const sys = provider.calls.at(-1)!.messages.find((m) => m.role === "system" && m.content.startsWith("WYNIKI NARZĘDZI"));
    expect(sys?.content).toContain("Kowalski");
    expect(r.response.citations).toEqual(["profile.identity"]);
  });
});

describe("runAgentTurn — tryby", () => {
  it("interpret_answer: klasyfikacja z modelu + add_detour", async () => {
    const provider = new MockProvider({
      replies: [
        j({ say: "Dobrze, idzie Pan do Ewy.", citations: [], actions: [{ type: "add_detour", args: { placeId: "ewa-home" } }], classification: "changed_plan" }),
      ],
    });
    const r = await runAgentTurn(provider, profile, ctx, [], "Idę najpierw do Ewy", { mode: "interpret_answer", toolStrategy: "prefetch" });
    expect(r.classification).toBe("changed_plan");
    expect(r.actions[0]).toMatchObject({ ok: true, requiresConfirmation: false });
    expect(r.events.some((e) => e.type === "patient_answer" && e.payload.classification === "changed_plan")).toBe(true);
  });

  it("interpret_answer: pusta odpowiedź = no_answer bez modelu; błędny JSON = heurystyka", async () => {
    const p = new MockProvider();
    expect((await runAgentTurn(p, profile, ctx, [], "  ", { mode: "interpret_answer" })).classification).toBe("no_answer");
    expect(p.calls).toHaveLength(0);
    const bad = new MockProvider({ replies: ["???"] });
    const r = await runAgentTurn(bad, profile, ctx, [], "nie pamiętam", { mode: "interpret_answer", toolStrategy: "prefetch" });
    expect(r.classification).toBe("forgot");
  });

  it("interpret_answer nie pozwala na create_task", async () => {
    const provider = new MockProvider({
      replies: [j({ say: "Ok.", citations: [], actions: [{ type: "create_task", args: { title: "X", dueAt: iso("12:00") } }], classification: "remembers" })],
    });
    const r = await runAgentTurn(provider, profile, ctx, [], "tak", { mode: "interpret_answer", toolStrategy: "prefetch" });
    expect(r.actions[0]?.ok).toBe(false);
  });

  it("daily_summary: dziennik jako narzędzie, bez akcji", async () => {
    const log = [createEvent("trigger_fired", { trigger: "T2_moving_away", reason: "x" }, { now: iso("10:00") })];
    const provider = new MockProvider({ replies: [j({ say: "O 10:00 był alarm T2.", citations: [], actions: [{ type: "speak", args: { text: "x" } }] })] });
    const r = await runAgentTurn(provider, profile, ctx, [], "Podsumuj dzień", { mode: "daily_summary", toolStrategy: "prefetch", eventLog: log });
    expect(r.toolCalls.some((t) => t.name === "get_event_log")).toBe(true);
    expect(r.actions[0]?.ok).toBe(false);
    expect(r.response.actions).toEqual([]);
  });
});

describe("pomocnicze", () => {
  it("classifyAnswerHeuristic", () => {
    expect(classifyAnswerHeuristic("Tak, idę do apteki")).toBe("remembers");
    expect(classifyAnswerHeuristic("Nie pamiętam")).toBe("forgot");
    expect(classifyAnswerHeuristic("nie wiem gdzie jestem, boję się")).toBe("confused");
    expect(classifyAnswerHeuristic("Idę najpierw do Ewy")).toBe("changed_plan");
    expect(classifyAnswerHeuristic("")).toBe("no_answer");
  });
  it("parseAgentResponse pomija niepoprawne akcje", () => {
    const r = parseAgentResponse(j({ say: "x", citations: [], actions: [{ type: "speak", args: { text: "a" } }, { type: "hack" }] }));
    expect(r.ok && r.response.actions).toHaveLength(1);
  });
});

describe("RAG", () => {
  it("wbudowane wytyczne: BM25 znajduje sekcję o testowaniu pamięci", async () => {
    const { DEFAULT_GUIDELINES, searchGuidelinesText } = await import("../src");
    expect(DEFAULT_GUIDELINES.length).toBeGreaterThan(10);
    expect(DEFAULT_GUIDELINES.some((c) => /źródła/i.test(c.section))).toBe(false);
    const hits = searchGuidelinesText("czy mogę zapytać, czy pamięta");
    expect(hits[0]?.file).toBe("nie-testowac-pamieci.md");
    expect(searchGuidelinesText("boi się, zagubiony, niepokój")[0]?.file).toBe("uspokajanie.md");
  });
  it("prompt systemowy dostaje pasujące fragmenty z cytowaniem pliku i sekcji", async () => {
    const provider = new MockProvider({ replies: [j({ say: "Jestem z Panem.", citations: [], actions: [] })] });
    await runAgentTurn(provider, profile, ctx, [], "Boję się, zgubiłem się", { toolStrategy: "prefetch" });
    expect(provider.calls[0]?.messages[0]?.content).toContain("guidelines/uspokajanie.md#");
  });
});

describe("ochrona przed nadgorliwym modelem (Bielik)", () => {
  it("bramka intencji: pytanie o plan nie może odwołać zadania ani pokazać karty ICE", async () => {
    const provider = new MockProvider({
      replies: [
        j({
          say: "Jutro o 11:30 bazarek.",
          citations: ["profile.tasks[t1]", "profile.tasks[t2]"],
          actions: [{ type: "update_task_status", args: { taskId: "t1", status: "cancelled" } }, { type: "show_ice_card", args: {} }],
        }),
      ],
    });
    const r = await runAgentTurn(provider, profile, ctx, [], "Jakie mam zadania jutro?", { toolStrategy: "prefetch" });
    expect(r.response.actions).toEqual([]);
    expect(r.actions.every((a) => !a.ok && a.errors[0]!.includes("bez prośby"))).toBe(true);
    // t2 nie pada w odpowiedzi → cytowanie usunięte; t1 i bazarek — zostają
    expect(r.response.citations).toEqual(expect.arrayContaining(["profile.tasks[t1]", "profile.places[market]"]));
    expect(r.response.citations).not.toContain("profile.tasks[t2]");
  });
  it("bramka przepuszcza akcję, o którą użytkownik prosi", async () => {
    const provider = new MockProvider({ replies: [j({ say: "Dobrze.", citations: [], actions: [{ type: "call_contact", args: { contactId: "anna" } }] })] });
    const r = await runAgentTurn(provider, profile, ctx, [], "Zadzwoń do córki", { toolStrategy: "prefetch" });
    expect(r.response.actions).toHaveLength(1);
  });
  it("inferCitations rozpoznaje odmianę i godziny", async () => {
    const { inferCitations } = await import("../src");
    expect(inferCitations("Jutro kupno jabłek o 11:30, potem Msza.", profile)).toEqual(expect.arrayContaining(["profile.tasks[t1]", "profile.routines[r2]"]));
    expect(inferCitations("Proszę zadzwonić do Anny.", profile)).toContain("profile.contacts[anna]");
    expect(inferCitations("Mieszka Pan przy ulicy Odyńca 25.", profile)).toContain("profile.places[home]");
  });
});

describe("fallbacki trybów (wnioski z eval na Bieliku)", () => {
  it("situationSummary: aktywne zadanie, miejsce, poza znanymi miejscami", async () => {
    const { situationSummary } = await import("../src");
    const s = situationSummary(profile, { now: iso("11:25"), activeTaskId: "t1", location: { lat: 52.1905, lng: 21.0215, ts: iso("11:25") } });
    expect(s.text).toContain("Kupić jabłka");
    expect(s.text).toContain("POZA znanymi miejscami");
    expect(s.text).toContain("daleko");
    expect(s.source).toContain("profile.tasks[t1]");
  });
  it("interpret_answer: create_task przy zmianie planu → add_detour; no_answer → heurystyka", async () => {
    const p1 = new MockProvider({ replies: [j({ say: "Dobrze.", citations: [], actions: [{ type: "create_task", args: { title: "Ewa", dueAt: iso("12:00"), placeId: "ewa-home" } }], classification: "changed_plan" })] });
    const r1 = await runAgentTurn(p1, profile, ctx, [], "Idę najpierw do Ewy", { mode: "interpret_answer", toolStrategy: "prefetch" });
    expect(r1.response.actions).toEqual([{ type: "add_detour", args: { placeId: "ewa-home" } }]);
    const p2 = new MockProvider({ replies: [j({ say: "Hm?", citations: [], actions: [], classification: "no_answer" })] });
    expect((await runAgentTurn(p2, profile, ctx, [], "Nie pamiętam.", { mode: "interpret_answer", toolStrategy: "prefetch" })).classification).toBe("forgot");
    const p3 = new MockProvider({ replies: [j({ say: "Dobrze.", citations: [], actions: [], classification: "changed_plan" })] });
    const r3 = await runAgentTurn(p3, profile, ctx, [], "Idę najpierw do Ewy", { mode: "interpret_answer", toolStrategy: "prefetch" });
    expect(r3.response.actions).toEqual([{ type: "add_detour", args: { placeId: "ewa-home" } }]);
  });
  it("morning_plan: brak akcji z modelu → plan z tekstu", async () => {
    const p = new MockProvider({ replies: [j({ say: "Rozumiem.", citations: [], actions: [] })] });
    const r = await runAgentTurn(p, profile, ctx, [], "Dziś o 15 pójdę do Ewy na herbatę.", { mode: "morning_plan", toolStrategy: "prefetch" });
    expect(r.actions[0]).toMatchObject({ ok: true, action: { type: "create_task", args: { placeId: "ewa-home", dueAt: iso("15:00") } } });
  });
  it("extractPlanHeuristic ignoruje liczby bez „o”", async () => {
    const { extractPlanHeuristic } = await import("../src");
    expect(extractPlanHeuristic("Mam 3 sprawy w aptece", profile, iso("09:00"))).toEqual([]);
    expect(extractPlanHeuristic("o 12:30 apteka", profile, iso("09:00"))).toHaveLength(1);
  });
});

describe("urwana lista", () => {
  it("dwa razy urwana odpowiedź → lista z planu dnia", async () => {
    const provider = new MockProvider({ replies: [j({ say: "Dziś ma Pan:", citations: [], actions: [] })] });
    const r = await runAgentTurn(provider, profile, { now: iso("08:00") }, [], "Co mam dziś?", { toolStrategy: "prefetch" });
    expect(provider.calls).toHaveLength(2);
    expect(r.response.say).toContain("11:30 Kupić jabłka i chleb na bazarku");
    expect(r.response.citations).toContain("profile.tasks[t1]");
  });
});

describe("morning_plan: data", () => {
  it("jutrzejsza data od modelu → dziś (chyba że pacjent mówi „jutro”)", async () => {
    const reply = j({ say: "Ok.", citations: [], actions: [{ type: "create_task", args: { title: "Ewa", dueAt: iso("15:00", "2026-12-07"), placeId: "ewa-home" } }] });
    const r1 = await runAgentTurn(new MockProvider({ replies: [reply] }), profile, ctx, [], "O 15 idę do Ewy", { mode: "morning_plan", toolStrategy: "prefetch" });
    expect(r1.response.actions[0]).toMatchObject({ args: { dueAt: iso("15:00") } });
    const r2 = await runAgentTurn(new MockProvider({ replies: [reply] }), profile, ctx, [], "Jutro o 15 idę do Ewy", { mode: "morning_plan", toolStrategy: "prefetch" });
    expect(r2.response.actions[0]).toMatchObject({ args: { dueAt: iso("15:00", "2026-12-07") } });
  });
});
