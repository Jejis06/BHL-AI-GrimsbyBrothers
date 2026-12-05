/**
 * TYMCZASOWA pętla agenta dla trybu ACP (opiekun/deweloper w JetBrains Air).
 * TODO(B2): podmienić na runAgentTurn z @kotwica/core, gdy feat/core-brain trafi do main.
 *
 * Tryby:
 *  - "native":   Ollama tool calls (max MAX_TOOL_ROUNDS rund), potem odpowiedź w JSON (AgentResponse).
 *  - "prefetch": model bez narzędzi (np. Bielik w Ollama) — kod sam woła narzędzia read-only
 *                i wkleja wyniki ze źródłami do kontekstu; model tylko formułuje odpowiedź.
 * W obu trybach fakty pochodzą wyłącznie z wyników narzędzi (z polem source).
 */
import {
  AGENT_RESPONSE_JSON_SCHEMA,
  DAY_NAMES_PL,
  buildSystemPrompt,
  createEvent,
  executeTool,
  isoDayOfWeek,
  localDate,
  parseAgentResponse,
  toolSpecsForLLM,
  validateAction,
  type ActionValidation,
  type AgentContext,
  type AgentResponse,
  type ChatMessage,
  type ChatRequest,
  type ChatResponse,
  type Event,
  type LLMProvider,
  type LLMToolSpec,
  type Profile,
  type ToolResult,
} from "@kotwica/core";
import { ToolsUnsupportedError } from "./llm/OllamaProvider";

export const MAX_TOOL_ROUNDS = 3;

/** Provider, który opcjonalnie przyjmuje AbortSignal (OllamaProvider). */
export type AbortableProvider = LLMProvider & {
  chat(req: ChatRequest, opts?: { signal?: AbortSignal }): Promise<ChatResponse>;
};

export interface TurnInput {
  provider: AbortableProvider;
  profile: Profile;
  context: AgentContext;
  /** Dziennik czarnej skrzynki (dla narzędzia get_event_log). */
  eventLog: readonly Event[];
  history: ChatMessage[];
  userText: string;
  signal?: AbortSignal;
  /** Wywoływane przy starcie/końcu narzędzia — do session/update tool_call. */
  onTool?: (ev: { id: string; name: string; args: unknown; phase: "start" | "end"; result?: unknown; error?: string }) => void;
}

export interface TurnOutput {
  response: AgentResponse;
  actions: ActionValidation[];
  events: Event[];
  history: ChatMessage[];
  mode: "native" | "prefetch";
}

// ---------- narzędzie tylko dla ACP: dziennik czarnej skrzynki ----------

export const EVENT_LOG_TOOL: LLMToolSpec = {
  name: "get_event_log",
  description:
    "Zwraca wpisy z dziennika zdarzeń (czarnej skrzynki): alarmy, eskalacje, odpowiedzi pacjenta, potwierdzone akcje. Opcjonalnie filtr po dacie YYYY-MM-DD i typach.",
  parameters: {
    type: "object",
    properties: {
      date: { type: "string", description: "Data YYYY-MM-DD; domyślnie dziś" },
      types: { type: "array", items: { type: "string" }, description: "np. trigger_fired, escalation_level" },
      limit: { type: "integer", minimum: 1, maximum: 50 },
    },
  },
};

function getEventLog(log: readonly Event[], ctx: AgentContext, args: Record<string, unknown>): ToolResult {
  const date = typeof args.date === "string" ? args.date : localDate(ctx.now);
  const types = Array.isArray(args.types) ? args.types.filter((t): t is string => typeof t === "string") : [];
  const limit = typeof args.limit === "number" ? Math.min(50, Math.max(1, args.limit)) : 30;
  const events = log
    .filter((e) => localDate(e.ts) === date && (types.length === 0 || types.includes(e.type)))
    // pomijamy szum techniczny, chyba że ktoś o niego prosi
    .filter((e) => types.length > 0 || (e.type !== "llm_call" && e.type !== "tool_call"))
    .slice(-limit);
  return {
    // ToolResult.tool jest typowany na narzędzia core; to narzędzie jest lokalne dla ACP.
    tool: "get_event_log" as ToolResult["tool"],
    data: { date, count: events.length, events },
    source: events.length ? events.map((e) => `log.events[${e.id}]`) : ["log.events"],
  };
}

function runTool(name: string, args: unknown, input: TurnInput): ToolResult {
  if (name === EVENT_LOG_TOOL.name) return getEventLog(input.eventLog, input.context, (args ?? {}) as Record<string, unknown>);
  return executeTool(name, args, { profile: input.profile, context: input.context });
}

// ---------- prompt ----------

function operatorPrompt(profile: Profile, ctx: AgentContext): string {
  const date = localDate(ctx.now);
  const day = DAY_NAMES_PL[isoDayOfWeek(date)];
  return `

TRYB OPERATORA (JetBrains Air):
Teraz rozmawiasz NIE z pacjentem, tylko z opiekunem lub deweloperem. O pacjencie (${profile.identity.firstName} ${profile.identity.lastName}) mów w trzeciej osobie („pan Jan”).
Dziś jest ${day}, ${date}, godz. ${ctx.now.slice(11, 16)}. Daty względne („jutro”, „w czwartek”) przeliczaj od dziś. Daty w akcjach w formacie ISO z offsetem, np. ${date}T10:00:00${ctx.now.slice(19)}.
Możesz odpowiadać nieco dłużej (do 6 zdań lub krótkiej listy), ale nadal tylko faktami z narzędzi.
Dodatkowe narzędzie: get_event_log — dziennik zdarzeń (alarmy, eskalacje).
Gdy opiekun prosi o dodanie zadania/wizyty: zaproponuj akcję create_task (tytuł, dueAt, placeId z get_place jeśli miejsce jest znane, why). Gdy prosi o zamknięcie/anulowanie: update_task_status. Aplikacja sama zapyta o zgodę — w "say" napisz, co proponujesz zapisać.`;
}

// ---------- tura ----------

let toolsSupported: boolean | null = null; // zapamiętane per proces

export async function runAcpTurn(input: TurnInput): Promise<TurnOutput> {
  const { provider, profile, context, history, userText, signal } = input;
  const events: Event[] = [];
  const usedSources = new Set<string>();
  const system: ChatMessage = { role: "system", content: buildSystemPrompt(profile) + operatorPrompt(profile, context) };
  const turnMessages: ChatMessage[] = [{ role: "user", content: userText }];
  const tools = [...toolSpecsForLLM(), EVENT_LOG_TOOL];

  const call = async (req: ChatRequest): Promise<ChatResponse> => {
    const res = await provider.chat(req, signal ? { signal } : {});
    events.push(
      createEvent("llm_call", {
        provider: provider.id,
        ...(res.model ? { model: res.model } : {}),
        latencyMs: res.latencyMs,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        channel: "acp",
      }),
    );
    return res;
  };

  const invoke = (id: string, name: string, args: unknown): string => {
    input.onTool?.({ id, name, args, phase: "start" });
    try {
      const r = runTool(name, args, input);
      r.source.forEach((s) => usedSources.add(s));
      events.push(createEvent("tool_call", { name, args, source: r.source, channel: "acp" }));
      input.onTool?.({ id, name, args, phase: "end", result: r.data });
      return JSON.stringify(r);
    } catch (e) {
      const error = (e as Error).message;
      events.push(createEvent("tool_call", { name, args, error, channel: "acp" }));
      input.onTool?.({ id, name, args, phase: "end", error });
      return JSON.stringify({ error });
    }
  };

  let mode: TurnOutput["mode"] = toolsSupported === false ? "prefetch" : "native";
  let finalText: string | null = null;

  if (mode === "native") {
    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const last = round === MAX_TOOL_ROUNDS;
        const res = await call({
          messages: [system, ...history, ...turnMessages],
          ...(last ? { jsonSchema: AGENT_RESPONSE_JSON_SCHEMA } : { tools }),
          temperature: 0.2,
        });
        toolsSupported = true;
        if (!res.toolCalls?.length || last) {
          finalText = res.text;
          break;
        }
        turnMessages.push({ role: "assistant", content: res.text, toolCalls: res.toolCalls });
        for (const tc of res.toolCalls) {
          turnMessages.push({ role: "tool", toolCallId: tc.id, name: tc.name, content: invoke(tc.id, tc.name, tc.arguments) });
        }
      }
    } catch (e) {
      if (!(e instanceof ToolsUnsupportedError)) throw e;
      toolsSupported = false;
      mode = "prefetch";
    }
  }

  if (mode === "prefetch") {
    const date = localDate(context.now);
    const calls: [string, Record<string, unknown>][] = [
      ["get_identity", {}],
      ["get_contacts", {}],
      ...nextDays(date, 7).map((d): [string, Record<string, unknown>] => ["get_today_plan", { date: d }]),
      ["get_place", { query: userText }],
      ["get_event_log", { date }],
    ];
    const results = calls.map(([name, args], i) => `### ${name} ${JSON.stringify(args)}\n${invoke(`pre_${i}`, name, args)}`);
    turnMessages.unshift({
      role: "system",
      content: `WYNIKI NARZĘDZI (jedyne dozwolone źródło faktów; cytuj pola "source"; pełna lista miejsc: get_place może zwrócić tylko najlepsze dopasowanie):\n${results.join("\n\n")}\n\nPełna lista miejsc z profilu: ${JSON.stringify(
        profile.places.map((p) => ({ id: p.id, name: p.name, kind: p.kind, source: `profile.places[${p.id}]` })),
      )}`,
    });
  }

  let response = finalText !== null ? parseAgentResponse(finalText) : null;
  if (!response || !response.ok) {
    // jedna próba wymuszenia formatu JSON (bez narzędzi)
    const res = await call({ messages: [system, ...history, ...turnMessages], jsonSchema: AGENT_RESPONSE_JSON_SCHEMA, temperature: 0.1 });
    response = parseAgentResponse(res.text);
    if (!response.ok) {
      const plain = (finalText ?? res.text).trim();
      response = {
        ok: true,
        response: {
          say: plain && !plain.startsWith("{") ? plain.slice(0, 600) : "Nie udało mi się przygotować odpowiedzi. Proszę spróbować inaczej sformułować pytanie.",
          citations: [],
          actions: [],
        },
      };
    }
  }

  const agentResponse = response.response;
  if (agentResponse.citations.length === 0 && usedSources.size > 0 && mode === "native") {
    agentResponse.citations = [...usedSources];
  }

  const actions = agentResponse.actions.map((a) => validateAction(a, profile));
  for (const v of actions) {
    if (v.ok) events.push(createEvent("action_proposed", { action: v.action, requiresConfirmation: v.requiresConfirmation, channel: "acp" }));
    else events.push(createEvent("action_rejected", { action: v.raw, reason: v.errors.join("; "), channel: "acp" }));
  }

  return {
    response: agentResponse,
    actions,
    events,
    history: [...history, { role: "user", content: userText }, { role: "assistant", content: agentResponse.say }],
    mode,
  };
}

function nextDays(date: string, n: number): string[] {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}
