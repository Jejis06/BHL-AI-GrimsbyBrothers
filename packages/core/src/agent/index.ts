import { z } from "zod";
import { ACTION_TYPES, ActionSchema, confirmationPrompt, describeAction, validateAction, type ActionType, type ActionValidation, type Actor } from "../actions";
import { toJsonSchema } from "../jsonSchema";
import type { AgentContext, Event, Profile } from "../schema";
import { ToolsUnsupportedError, type ChatMessage, type ChatRequest, type ChatResponse, type LLMProvider, type LLMToolSpec } from "../llm";
import { executeTool, getCurrentContext, rankGuidelines, toolSpecsForLLM, type GuidelineChunk, type ToolResult } from "../tools";
import { formatDistancePl } from "../geo";
import { DEFAULT_GUIDELINES } from "../rag";
import { PatientAnswerClassSchema, honorific, type PatientAnswerClass } from "../escalation";
import { buildSystemPrompt } from "../prompts";
import { createEvent } from "../log";
import { DAY_NAMES_PL, addDays, dateFromText, isoDayOfWeek, localDate, localTime, timesFromText } from "../time";
import { normalizePl } from "../text";

/** Odpowiedź agenta wymuszona schematem JSON (SPEC §4). */
export const AgentResponseSchema = z.object({
  /** Krótka odpowiedź po polsku (1–3 zdania). */
  say: z.string().min(1).max(600),
  /** Źródła faktów, np. "profile.tasks[t2]". */
  citations: z.array(z.string()),
  actions: z.array(ActionSchema),
});
export type AgentResponse = z.infer<typeof AgentResponseSchema>;

/** JSON Schema odpowiedzi — przekazuj jako ChatRequest.jsonSchema. */
export const AGENT_RESPONSE_JSON_SCHEMA = toJsonSchema(AgentResponseSchema);

/**
 * Luźny schemat do structured output modeli lokalnych: akcje jako {type, args} bez unii
 * (małe modele i gramatyki GBNF gorzej radzą sobie z dużym anyOf). Walidację robi validateAction.
 */
export const AgentResponseLooseSchema = z.object({
  say: z.string(),
  citations: z.array(z.string()),
  actions: z.array(z.object({ type: z.enum(ACTION_TYPES), args: z.record(z.string(), z.unknown()) })),
});
export const AGENT_RESPONSE_LOOSE_JSON_SCHEMA = toJsonSchema(AgentResponseLooseSchema);

/** Odpowiedź interpretera (tryb interpret_answer) — z klasyfikacją odpowiedzi pacjenta. */
export const InterpretResponseSchema = AgentResponseLooseSchema.extend({ classification: PatientAnswerClassSchema });
export const INTERPRET_RESPONSE_JSON_SCHEMA = toJsonSchema(InterpretResponseSchema);

export type ParseAgentResponseResult = { ok: true; response: AgentResponse } | { ok: false; error: string; text: string };

/** Wyciąga obiekt JSON z tekstu modelu (toleruje ```json, tekst przed/po). */
export function extractJson(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("brak obiektu JSON");
  }
}

/**
 * Parsuje tekst modelu (toleruje otoczkę ```json i tekst wokół). Brakujące `citations`/`actions`
 * uzupełnia pustą listą, niepoprawne akcje pomija. Do walidacji akcji z komunikatem błędu
 * używaj parseAgentResponseRaw + validateAction.
 */
export function parseAgentResponse(text: string): ParseAgentResponseResult {
  const raw = parseAgentResponseRaw(text);
  if (!raw.ok) return raw;
  const actions = raw.rawActions.flatMap((a) => {
    const r = ActionSchema.safeParse(a);
    return r.success ? [r.data] : [];
  });
  return { ok: true, response: { say: raw.say, citations: raw.citations, actions } };
}

export type ParseAgentResponseRawResult =
  | { ok: true; say: string; citations: string[]; rawActions: unknown[]; extra: Record<string, unknown> }
  | { ok: false; error: string; text: string };

export function parseAgentResponseRaw(text: string): ParseAgentResponseRawResult {
  let json: unknown;
  try {
    json = extractJson(text);
  } catch (e) {
    return { ok: false, error: `Niepoprawny JSON: ${(e as Error).message}`, text };
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return { ok: false, error: "Oczekiwano obiektu JSON", text };
  const o = json as Record<string, unknown>;
  const say = typeof o.say === "string" ? o.say.trim() : "";
  if (!say) return { ok: false, error: "Brak pola say", text };
  const citations = Array.isArray(o.citations) ? o.citations.filter((c): c is string => typeof c === "string" && c.trim() !== "") : [];
  const rawActions = Array.isArray(o.actions) ? o.actions : [];
  const { say: _s, citations: _c, actions: _a, ...extra } = o;
  return { ok: true, say: say.slice(0, 600), citations, rawActions, extra };
}

// ---------- tryby i opcje ----------

/** chat — rozmowa; interpret_answer — klasyfikacja odpowiedzi na alarm; morning_plan — planista; daily_summary — kronikarz. */
export type AgentMode = "chat" | "interpret_answer" | "morning_plan" | "daily_summary";

/**
 * native — model sam woła narzędzia (tool calling);
 * prefetch — kod woła narzędzia read-only z góry i wkleja wyniki (dla modeli bez tool calling, np. Bielik w Ollama);
 * auto — native, a gdy provider rzuci ToolsUnsupportedError → prefetch.
 */
export type ToolStrategy = "native" | "prefetch" | "auto";

/** Dodatkowe narzędzie read-only zdefiniowane przez aplikację (np. dziennik zdarzeń w ACP). */
export interface AgentExtraTool {
  spec: LLMToolSpec;
  run(args: Record<string, unknown>, env: { profile: Profile; context: AgentContext }): { data: unknown; source: string[] };
  /** Argumenty do wywołania w trybie prefetch; null/undefined = nie wołaj z góry. */
  prefetchArgs?: Record<string, unknown> | null;
}

export interface AgentTurnOptions {
  /** Wytyczne komunikacji (RAG); domyślnie DEFAULT_GUIDELINES z data/guidelines. Pusta tablica = bez RAG. */
  guidelines?: readonly GuidelineChunk[];
  /** Ile najlepiej pasujących fragmentów wytycznych dokleić do promptu (domyślnie 2). */
  promptGuidelines?: number;
  /** Maks. liczba rund wywołań narzędzi w jednej turze (domyślnie 3). */
  maxToolRounds?: number;
  temperature?: number;
  mode?: AgentMode;
  toolStrategy?: ToolStrategy;
  /** Kto rozmawia z agentem (domyślnie pacjent). Wpływa na walidację akcji. */
  actor?: Actor;
  /** Dodatkowy tekst systemowy (np. tryb operatora w ACP). */
  systemExtra?: string;
  /** Dodatkowe narzędzia read-only. */
  extraTools?: readonly AgentExtraTool[];
  /** Dziennik zdarzeń — dostępny jako narzędzie get_event_log (tryb daily_summary, ACP). */
  eventLog?: readonly Event[];
  /** Prefetch: plan dnia na ile kolejnych dni (domyślnie 2: dziś i jutro). */
  prefetchDays?: number;
  /** Dozwolone typy akcji (domyślnie zależne od trybu). */
  allowedActions?: readonly ActionType[];
  /** Wywoływane przy starcie/końcu narzędzia (np. ACP session/update tool_call). */
  onTool?: (ev: { id: string; name: string; args: unknown; phase: "start" | "end"; result?: unknown; error?: string }) => void;
  /** Kanał w zdarzeniach dziennika, np. "acp", "mobile". */
  channel?: string;
  /**
   * Bramka intencji (domyślnie włączona w trybie chat): akcja przechodzi tylko, gdy wypowiedź
   * użytkownika wprost o nią prosi (np. „dodaj”, „odwołaj”, „zadzwoń”). Małe modele lubią dopisywać akcje.
   */
  intentGate?: boolean;
  /** Zadanie z poprzedniej tury, któremu brakowało godziny (AgentTurnResult.pendingAction). */
  pendingAction?: unknown;
}

export interface AgentToolCallRecord {
  name: string;
  args: unknown;
  result: ToolResult | { tool: string; data: unknown; source: string[] } | { error: string };
}

export interface AgentTurnResult {
  response: AgentResponse;
  /** Akcje po walidacji; wykonanie (i potwierdzenie) po stronie aplikacji. */
  actions: ActionValidation[];
  toolCalls: AgentToolCallRecord[];
  /** Zdarzenia do dziennika (llm_call, tool_call, action_proposed…). */
  events: Event[];
  /** Historia rozszerzona o tę turę. */
  history: ChatMessage[];
  /** Jak zebrano fakty w tej turze. */
  strategy?: "native" | "prefetch";
  /** Tryb interpret_answer: klasyfikacja odpowiedzi pacjenta. */
  classification?: PatientAnswerClass;
  /** true, gdy model nie dał poprawnej odpowiedzi i użyto szablonu. */
  fallback?: boolean;
  /** create_task wstrzymany, bo brakowało godziny — przekaż w options.pendingAction następnej tury. */
  pendingAction?: unknown;
}

export const DEFAULT_ALLOWED_ACTIONS: Record<AgentMode, readonly ActionType[]> = {
  chat: ACTION_TYPES,
  interpret_answer: ["snooze_monitoring", "add_detour", "escalate", "show_ice_card", "call_contact", "speak"],
  morning_plan: ["create_task", "add_detour", "update_task_status"],
  daily_summary: [],
};

// ---------- bramka intencji ----------

/** Słowa (bez polskich znaków), które muszą paść w wypowiedzi, żeby akcja danego typu miała sens. */
export const ACTION_INTENT: Partial<Record<ActionType, RegExp>> = {
  create_task: /(dodaj|zapisz|zaplanuj|wpisz|umow|przypomnij|utworz|nowe zadanie|nowa wizyte|nowa wizyta|zanotuj)/,
  update_task_status: /(odwolaj|anuluj|usun|skasuj|zrobion|zrobil|wykonan|zalatwion|zamknij|oznacz|nie pojde|nie ide|odpusc)/,
  call_contact: /(zadzwon|polacz|telefon|dzwon)/,
  show_ice_card: /(pomocy|ratunku|zgubil|karta ice|karte ice|nie wiem gdzie)/,
  escalate: /(pomocy|ratunku|zgubil|nie wiem gdzie|boje sie)/,
  add_detour: /(najpierw|po drodze|wstapie|zamiast|zmieniam|zmiana planu|ide do|pojde do|idziemy do)/,
  snooze_monitoring: /(wycisz|nie przeszkadzaj|cisza|pozniej)/,
};

/** Czy wypowiedź użytkownika uzasadnia akcję danego typu (speak — zawsze). */
export function actionIntentAllowed(type: ActionType, userText: string): boolean {
  const re = ACTION_INTENT[type];
  return !re || re.test(normalizePl(userText));
}

// ---------- dziennik zdarzeń jako narzędzie ----------

/** Narzędzie get_event_log nad dziennikiem czarnej skrzynki. */
export function eventLogTool(log: readonly Event[], opts: { prefetch?: boolean } = {}): AgentExtraTool {
  return {
    spec: {
      name: "get_event_log",
      description:
        "Zwraca wpisy z dziennika zdarzeń (czarnej skrzynki): alarmy, eskalacje, odpowiedzi pacjenta, potwierdzone akcje. Filtr po dacie YYYY-MM-DD (domyślnie dziś) i typach.",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string", description: "Data YYYY-MM-DD; domyślnie dziś" },
          types: { type: "array", items: { type: "string" }, description: "np. trigger_fired, escalation_level" },
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
      },
    },
    prefetchArgs: opts.prefetch === false ? null : {},
    run(args, env) {
      const date = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : localDate(env.context.now);
      const types = Array.isArray(args.types) ? args.types.filter((t): t is string => typeof t === "string") : [];
      const limit = typeof args.limit === "number" ? Math.min(50, Math.max(1, Math.floor(args.limit))) : 30;
      const events = log
        .filter((e) => localDate(e.ts) === date && (types.length === 0 || types.includes(e.type)))
        // szum techniczny pomijamy, chyba że ktoś o niego prosi
        .filter((e) => types.length > 0 || (e.type !== "llm_call" && e.type !== "tool_call"))
        .slice(-limit)
        .map((e) => ({ id: e.id, time: localTime(e.ts), type: e.type, payload: e.payload }));
      return { data: { date, count: events.length, events }, source: events.length ? events.map((e) => `log.events[${e.id}]`) : ["log.events"] };
    },
  };
}

// ---------- prompty trybów ----------

function modePrompt(mode: AgentMode, profile: Profile, ctx: AgentContext): string {
  const date = localDate(ctx.now);
  const p = honorific(profile);
  const offset = /([+-]\d\d:\d\d|Z)$/.exec(ctx.now)?.[1] ?? "+01:00";
  const when = `Teraz: ${DAY_NAMES_PL[isoDayOfWeek(date)]}, ${date}, godz. ${localTime(ctx.now)}. Jutro: ${addDays(date, 1)}. Daty w akcjach: ISO z offsetem, np. ${addDays(date, 1)}T10:00:00${offset}.`;
  switch (mode) {
    case "chat":
      return `\n\n${when}`;
    case "interpret_answer":
      return `\n\nTRYB: INTERPRETACJA ODPOWIEDZI NA ALARM.
${when}
Aplikacja zapytała pacjenta, czy pamięta, dokąd idzie. Wiadomość użytkownika to odpowiedź pacjenta.
Dodaj pole "classification" z jedną wartością:
- remembers — wie, dokąd idzie i po co (np. „tak, idę do apteki”),
- forgot — nie pamięta (np. „nie wiem”, „zapomniałem”),
- confused — jest zagubiony, przestraszony, nie wie gdzie jest,
- changed_plan — świadomie zmienił plan (np. „idę najpierw do Ewy”) → akcja add_detour z placeId miejsca (NIE create_task),
- no_answer — brak sensownej odpowiedzi.
"say": jedno lub dwa krótkie, spokojne zdania do pacjenta. Nie oceniaj. Nie testuj pamięci.`;
    case "morning_plan":
      return `\n\nTRYB: PLANISTA PORANKA.
${when}
Wiadomość użytkownika to plan pacjenta na dziś. Dla każdej czynności z godziną zaproponuj create_task (dueAt dziś, placeId z listy miejsc, jeśli pasuje).
Gdy ${p} idzie gdzieś teraz — add_detour. Nie wymyślaj godzin: jeśli brak godziny, zapytaj w "say".
Przykład: „O 12 idę do apteki” → "actions": [{"type": "create_task", "args": {"title": "Apteka", "dueAt": "${date}T12:00:00${offset}", "placeId": "<id apteki z listy miejsc>"}}]
"say": krótko powtórz plan do potwierdzenia.`;
    case "daily_summary":
      return `\n\nTRYB: KRONIKARZ (dla opiekuna).
${when}
Napisz krótkie podsumowanie dnia pacjenta dla opiekuna na podstawie dziennika zdarzeń i planu dnia (3–6 zdań, trzecia osoba).
Wymień alarmy, eskalacje, potwierdzone zmiany planu. Bez akcji ("actions": []).`;
  }
}

// ---------- sytuacja teraz (krótko, na górze kontekstu) ----------

/**
 * Zwięzły opis bieżącej sytuacji ze źródłami — małe modele gubią fakty w długich wynikach narzędzi.
 * Liczone deterministycznie z get_current_context.
 */
export function situationSummary(profile: Profile, context: AgentContext): { text: string; source: string[] } {
  const r = getCurrentContext({ profile, context });
  const d = r.data;
  const lines = [`- Teraz: ${DAY_NAMES_PL[isoDayOfWeek(d.date)]} ${d.date}, godz. ${d.time}.`];
  if (d.activeTask) {
    const t = profile.tasks.find((x) => x.id === d.activeTask!.id);
    const pl = t?.placeId ? profile.places.find((x) => x.id === t.placeId) : undefined;
    lines.push(
      `- Aktywne zadanie [profile.tasks[${d.activeTask.id}]]: „${d.activeTask.title}” o ${localTime(d.activeTask.dueAt)}` +
        `${d.activeTask.why ? `, po co: ${d.activeTask.why}` : ""}${pl ? `, miejsce [profile.places[${pl.id}]]: ${pl.name} (${pl.description})` : ""}.`,
    );
  } else lines.push("- Brak aktywnego zadania.");
  if (d.location) {
    const n = d.nearestPlace;
    lines.push(
      n?.inside
        ? `- Pacjent jest w miejscu [profile.places[${n.id}]]: ${n.name}.`
        : n && n.distanceM <= 300
          ? `- Pacjent jest POZA znanymi miejscami, ${formatDistancePl(n.distanceM)} od miejsca [profile.places[${n.id}]] ${n.name} (NIE jest w nim).`
          : "- Pacjent jest POZA znanymi miejscami, daleko od nich (nie podawaj nazwy miejsca, w którym jest — nie wiemy).",
    );
    if (d.target?.nav) lines.push(`- Do celu (${d.target.label}): ${formatDistancePl(d.target.nav.distanceM)}, kierunek: ${d.target.nav.direction}.`);
    if (d.home?.nav) lines.push(`- Do domu [profile.places[${d.home.placeId}]]: ${formatDistancePl(d.home.nav.distanceM)}, kierunek: ${d.home.nav.direction}, adres: ${d.home.address}.`);
  } else lines.push("- Lokalizacja nieznana.");
  return { text: `SYTUACJA TERAZ (fakty ze źródłami w nawiasach):\n${lines.join("\n")}`, source: r.source };
}

/** Miejsca wymienione w tekście (także „do Ewy” → mieszkanie Ewy), bez domu. */
export function placesMentioned(text: string, profile: Profile): string[] {
  const refs = inferCitations(text, profile);
  const ids = new Set(refs.flatMap((s) => /^profile\.places\[(.+)\]$/.exec(s)?.[1] ?? []));
  for (const s of refs) {
    const cid = /^profile\.contacts\[(.+)\]$/.exec(s)?.[1];
    const c = cid ? profile.contacts.find((x) => x.id === cid) : undefined;
    if (!c) continue;
    const first = normalizePl(c.name.split(/\s+/)[0] ?? "").slice(0, 2);
    for (const pl of profile.places) if (pl.kind === "friend" && normalizePl(pl.name).split(/\s+/).some((w) => w.startsWith(first))) ids.add(pl.id);
  }
  return [...ids].filter((id) => profile.places.find((p) => p.id === id)?.kind !== "home");
}

/**
 * Plan z wolnego tekstu bez modelu (fallback planisty): pary „godzina + miejsce”, np. „o 15 do Ewy”.
 * Zwraca surowe akcje create_task (walidacja jak zwykle).
 */
export function extractPlanHeuristic(text: string, profile: Profile, now: string): unknown[] {
  const t = normalizePl(text);
  const offset = /([+-]\d\d:\d\d|Z)$/.exec(now)?.[1] ?? "+01:00";
  const times = [...t.matchAll(/(?:\bo\s+|\b)(\d{1,2})(?:[:.](\d{2}))?(?=\b)/g)]
    .map((m) => ({ h: Number(m[1]), m: m[2] ? Number(m[2]) : 0, idx: m.index ?? 0, explicit: /\bo\s+$/.test(t.slice(0, (m.index ?? 0) + 2)) || !!m[2] }))
    .filter((x) => x.explicit && x.h <= 23 && x.m <= 59);
  const places = placesMentioned(text, profile);
  if (times.length === 0 || places.length === 0) return [];
  const date = localDate(now);
  return places.slice(0, times.length).map((placeId, i) => {
    const tm = times[i]!;
    const pl = profile.places.find((p) => p.id === placeId)!;
    return {
      type: "create_task",
      args: { title: pl.name, dueAt: `${date}T${String(tm.h).padStart(2, "0")}:${String(tm.m).padStart(2, "0")}:00${offset}`, placeId },
    };
  });
}

/**
 * Odpowiedź interpretera na „nie pamiętam” / zagubienie — z szablonu, z faktów (cel, opis miejsca, dom).
 * Spokojna, bez oceniania; dalsze kroki robi drabina eskalacji (L2/L3).
 */
export function interpretTemplate(profile: Profile, context: AgentContext, c: "forgot" | "confused"): { say: string; citations: string[] } {
  const p = honorific(profile);
  const addr = profile.identity.preferredAddress;
  const d = getCurrentContext({ profile, context }).data;
  const task = d.activeTask ? profile.tasks.find((t) => t.id === d.activeTask!.id) : undefined;
  const pl = task?.placeId ? profile.places.find((x) => x.id === task.placeId) : undefined;
  const home = profile.places.find((x) => x.kind === "home");
  if (c === "forgot" && task) {
    const where = pl ? ` ${pl.name}: ${pl.description}` : "";
    return {
      say: `Nic nie szkodzi, ${addr}. Idzie ${p} na: ${task.title.toLowerCase()}${task.why ? ` (${task.why})` : ""}.${where ? ` Miejsce to${where}` : ""}`.slice(0, 600),
      citations: [`profile.tasks[${task.id}]`, ...(pl ? [`profile.places[${pl.id}]`] : [])],
    };
  }
  const first = profile.contacts[0];
  const homeNav = d.home?.nav;
  return {
    say:
      `${addr}, jestem z ${p === "Pan" ? "Panem" : "Panią"}. Jest ${p} bezpieczn${p === "Pan" ? "y" : "a"}.` +
      (homeNav ? ` Dom jest ${formatDistancePl(homeNav.distanceM)} stąd, kierunek: ${homeNav.direction}.` : "") +
      (first ? ` Możemy zadzwonić do: ${first.name} (${first.relation}).` : ""),
    citations: [...(home && homeNav ? [`profile.places[${home.id}]`] : []), ...(first ? [`profile.contacts[${first.id}]`] : [])],
  };
}

/**
 * Daty w create_task liczy kod, nie model: gdy wypowiedź wskazuje dzień („jutro”, „w czwartek”, „10.12”),
 * data dueAt jest nadpisywana; gdy jest jedna godzina i jedno zadanie — także godzina.
 * Bielik potrafił zapisać „w czwartek” jako poniedziałek.
 * @param defaultDate data, gdy wypowiedź nie wskazuje dnia (plan poranka = dziś); null = zostaw datę modelu.
 */
export function normalizeTaskDates(actions: readonly unknown[], userText: string, now: string, defaultDate: string | null = null): unknown[] {
  const date = dateFromText(userText, now) ?? defaultDate;
  const times = timesFromText(userText);
  const offset = /([+-]\d\d:\d\d|Z)$/.exec(now)?.[1] ?? "+01:00";
  const tasks = actions.filter((a) => (a as { type?: unknown })?.type === "create_task").length;
  return actions.map((a) => {
    const o = a as { type?: unknown; args?: Record<string, unknown> };
    if (o?.type !== "create_task" || !o.args) return a;
    const cur = typeof o.args.dueAt === "string" ? o.args.dueAt : "";
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(cur);
    const d = date ?? m?.[1];
    const t = tasks === 1 && times.length === 1 ? times[0] : m?.[2];
    if (!d || !t) return a;
    const dueAt = `${d}T${t}:00${offset}`;
    return dueAt === cur ? a : { ...o, args: { ...o.args, dueAt } };
  });
}

const KIND_HINTS: Partial<Record<Profile["places"][number]["kind"], RegExp>> = {
  home: /\b(w )?domu\b|\bdom\b/,
  clinic: /lekarz|doktor|\bdr\b|przychodni/,
  church: /kosciol|msz[aey]/,
  park: /\bpark/,
};

/**
 * create_task może zawierać tylko fakty z prośby: godzina musi paść w wypowiedzi (inaczej odrzut — trzeba
 * zapytać), a placeId zostaje tylko, gdy miejsce zostało wymienione (nazwą, ulicą albo rodzajem: „u lekarza”).
 * Bielik dopisywał wymyśloną godzinę i przychodnię do „w piątek mam proktologa”.
 */
export function groundTaskFacts(action: unknown, text: string, profile: Profile): { ok: true; action: unknown } | { ok: false; reason: string } {
  const o = action as { type?: unknown; args?: Record<string, unknown> };
  if (o?.type !== "create_task" || !o.args) return { ok: true, action };
  if (timesFromText(text).length === 0) return { ok: false, reason: "brak godziny w prośbie użytkownika — trzeba o nią zapytać" };
  const args = { ...o.args };
  const t = normalizePl(text);
  if (typeof args.placeId === "string") {
    const pl = profile.places.find((p) => p.id === args.placeId);
    const named = placesMentioned(text, profile).includes(String(args.placeId)) || (pl && KIND_HINTS[pl.kind]?.test(t));
    if (!named) delete args.placeId;
  }
  if (typeof args.address === "string") {
    const street = normalizePl(args.address).split(/[\s,]+/).find((w) => w.length >= 4 && !/^ul/.test(w));
    if (!street || !t.includes(street.slice(0, Math.max(4, street.length - 2)))) delete args.address;
  }
  return { ok: true, action: { ...o, args } };
}

// ---------- pętla agenta ----------

/**
 * Jedna tura agenta: system prompt (+RAG) → (tool calls → wyniki)* → AgentResponse (JSON) → walidacja.
 * - Fakty tylko z narzędzi; brak cytowań → uzupełniane ze źródeł użytych narzędzi / dopasowania do profilu.
 * - Akcje spoza whitelisty lub trybu są odrzucane; zapisów nie wykonuje (robi to aplikacja po zgodzie).
 * - Niepoprawny JSON → jedna ponowna próba z wymuszonym schematem → szablon (fallback).
 * Każde wywołanie LLM, narzędzia i akcja → zdarzenie do dziennika.
 */
export async function runAgentTurn(
  provider: LLMProvider,
  profile: Profile,
  context: AgentContext,
  history: ChatMessage[],
  userText: string,
  options: AgentTurnOptions = {},
): Promise<AgentTurnResult> {
  const mode = options.mode ?? "chat";
  const maxRounds = options.maxToolRounds ?? 3;
  const temperature = options.temperature ?? 0.2;
  const actor = options.actor ?? "patient";
  const channel = options.channel ? { channel: options.channel } : {};
  const allowed = new Set(options.allowedActions ?? DEFAULT_ALLOWED_ACTIONS[mode]);
  const gate = options.intentGate ?? mode === "chat";
  const events: Event[] = [];
  const toolCalls: AgentToolCallRecord[] = [];
  const usedSources = new Set<string>();
  const ev = (type: Parameters<typeof createEvent>[0], payload: Record<string, unknown>) =>
    events.push(createEvent(type, { ...payload, ...channel } as never, { now: context.now }));

  const extraTools: AgentExtraTool[] = [...(options.extraTools ?? [])];
  if (options.eventLog && !extraTools.some((t) => t.spec.name === "get_event_log")) {
    // dziennik dokładamy z góry w kronikarzu i gdy pytanie jest o dziennik/alarmy (bez tego model zgaduje „brak alarmów”)
    const aboutLog = /dziennik|alarm|zdarzen|eskalac|czarn/.test(normalizePl(userText));
    extraTools.push(eventLogTool(options.eventLog, { prefetch: mode === "daily_summary" || aboutLog }));
  }
  const tools: LLMToolSpec[] = [...toolSpecsForLLM(), ...extraTools.map((t) => t.spec)];
  const responseSchema = mode === "interpret_answer" ? INTERPRET_RESPONSE_JSON_SCHEMA : AGENT_RESPONSE_LOOSE_JSON_SCHEMA;

  // interpret_answer: pusta odpowiedź = no_answer, bez modelu
  if (mode === "interpret_answer" && !userText.trim()) {
    const response: AgentResponse = { say: `Jestem tutaj. Pomogę ${honorific(profile) === "Pan" ? "Panu" : "Pani"}.`, citations: [], actions: [] };
    ev("patient_answer", { text: "", classification: "no_answer" });
    return { response, actions: [], toolCalls, events, history, classification: "no_answer", fallback: true };
  }

  const guidelines = options.guidelines ?? DEFAULT_GUIDELINES;
  const relevant = userText.trim() ? rankGuidelines(guidelines, userText, options.promptGuidelines ?? 2) : [];
  const situation = mode === "daily_summary" ? null : situationSummary(profile, context);
  situation?.source.forEach((src) => usedSources.add(src));
  const system: ChatMessage = {
    role: "system",
    content:
      buildSystemPrompt(profile, relevant) +
      modePrompt(mode, profile, context) +
      (options.systemExtra ?? "") +
      (situation ? `\n\n${situation.text}` : "") +
      (options.actor === "caregiver" ? "" : `\n\nPAMIĘTAJ: mów do pacjenta „${honorific(profile)}” (np. „ma ${honorific(profile)}”), nigdy na „ty”. Tylko fakty z narzędzi i z sytuacji powyżej.`),
  };
  const turn: ChatMessage[] = [{ role: "user", content: userText }];
  const env = { profile, context, guidelines };

  const call = async (req: ChatRequest): Promise<ChatResponse> => {
    const res = await provider.chat(req);
    ev("llm_call", {
      provider: provider.id,
      ...(res.model ? { model: res.model } : {}),
      latencyMs: res.latencyMs,
      promptTokens: res.usage.promptTokens,
      completionTokens: res.usage.completionTokens,
      mode,
    });
    return res;
  };

  const invoke = (id: string, name: string, args: unknown): string => {
    options.onTool?.({ id, name, args, phase: "start" });
    try {
      const extra = extraTools.find((t) => t.spec.name === name);
      const r = extra
        ? { tool: name, ...extra.run((args ?? {}) as Record<string, unknown>, { profile, context }) }
        : executeTool(name, args, env);
      r.source.forEach((s) => usedSources.add(s));
      toolCalls.push({ name, args, result: r });
      ev("tool_call", { name, args, source: r.source });
      options.onTool?.({ id, name, args, phase: "end", result: r.data });
      return JSON.stringify(r);
    } catch (e) {
      const error = (e as Error).message;
      toolCalls.push({ name, args, result: { error } });
      ev("tool_call", { name, args, error });
      options.onTool?.({ id, name, args, phase: "end", error });
      return JSON.stringify({ error });
    }
  };

  let strategy: "native" | "prefetch" = options.toolStrategy === "prefetch" ? "prefetch" : "native";
  let finalText: string | null = null;

  if (strategy === "native") {
    try {
      for (let round = 0; round <= maxRounds; round++) {
        const last = round === maxRounds;
        const res = await call({
          messages: [system, ...history, ...turn],
          ...(last ? { jsonSchema: responseSchema } : { tools }),
          temperature,
        });
        if (!res.toolCalls?.length || last) {
          finalText = res.text;
          break;
        }
        turn.push({ role: "assistant", content: res.text, toolCalls: res.toolCalls });
        for (const tc of res.toolCalls) {
          turn.push({ role: "tool", toolCallId: tc.id, name: tc.name, content: invoke(tc.id, tc.name, tc.arguments) });
        }
      }
    } catch (e) {
      if (!(e instanceof ToolsUnsupportedError) || options.toolStrategy === "native") throw e;
      strategy = "prefetch";
    }
  }

  if (strategy === "prefetch") {
    const date = localDate(context.now);
    const days = options.prefetchDays ?? 2;
    const calls: [string, Record<string, unknown>][] = [
      ["get_current_context", {}],
      ["get_identity", {}],
      ["get_contacts", {}],
      ...Array.from({ length: days }, (_, i): [string, Record<string, unknown>] => ["get_today_plan", { date: addDays(date, i) }]),
      ["get_route_home", {}],
    ];
    if (userText.trim()) calls.push(["get_place", { query: userText }]);
    for (const t of extraTools) if (t.prefetchArgs) calls.push([t.spec.name, t.prefetchArgs]);
    const results = calls.map(([name, args], i) => `### ${name} ${JSON.stringify(args)}\n${invoke(`pre_${i}`, name, args)}`);
    const places = profile.places.map((p) => ({ id: p.id, name: p.name, kind: p.kind, source: `profile.places[${p.id}]` }));
    turn.unshift({
      role: "system",
      content: `WYNIKI NARZĘDZI — jedyne dozwolone źródło faktów. Do "citations" wpisuj wartości pól "source" faktów, których użyłeś.\n${results.join(
        "\n\n",
      )}\n\n### lista miejsc (placeId)\n${JSON.stringify(places)}`,
    });
    const res = await call({ messages: [system, ...history, ...turn], jsonSchema: responseSchema, temperature });
    finalText = res.text;
  }

  let raw = finalText !== null ? parseAgentResponseRaw(finalText) : null;
  if (raw?.ok && /:\s*$/.test(raw.say)) {
    // gramatyka JSON nie pozwala na surowy znak nowej linii — model urywa listę po dwukropku
    turn.push({ role: "assistant", content: finalText ?? "" });
    turn.push({ role: "user", content: "Odpowiedź urwała się po dwukropku. Podaj pełną odpowiedź w JEDNEJ linii, pozycje oddzielone średnikami." });
    const res = await call({ messages: [system, ...history, ...turn], jsonSchema: responseSchema, temperature: 0.1 });
    const retry = parseAgentResponseRaw(res.text);
    if (retry.ok && !/:\s*$/.test(retry.say)) raw = retry;
    else if (raw.ok) {
      // nadal urwane — dopisz listę z narzędzia (plan dnia), żeby odpowiedź miała treść
      const t = normalizePl(userText);
      const date = addDays(localDate(context.now), /pojutrze/.test(t) ? 2 : /jutro/.test(t) ? 1 : 0);
      const plan = executeTool("get_today_plan", { date }, env);
      const items = (plan.data as { items: { time: string; title: string }[] }).items;
      raw = { ...raw, say: `${raw.say} ${items.length ? items.map((i) => `${i.time} ${i.title}`).join("; ") : "brak zaplanowanych zajęć"}.`.slice(0, 600) };
      plan.source.forEach((src) => usedSources.add(src));
    }
  }
  if (!raw || !raw.ok) {
    // jedna próba wymuszenia formatu JSON (bez narzędzi)
    const res = await call({ messages: [system, ...history, ...turn], jsonSchema: responseSchema, temperature: 0.1 });
    raw = parseAgentResponseRaw(res.text);
  }

  let fallback = false;
  let say: string;
  let citations: string[];
  let rawActions: unknown[];
  let classification: PatientAnswerClass | undefined;
  if (raw.ok) {
    say = raw.say;
    citations = raw.citations;
    rawActions = raw.rawActions;
    const c = PatientAnswerClassSchema.safeParse(raw.extra.classification);
    if (c.success) classification = c.data;
  } else {
    fallback = true;
    const t = fallbackResponse(profile, mode, userText);
    say = t.say;
    citations = t.citations;
    rawActions = [];
  }
  if (mode === "interpret_answer") {
    // model bywa niepewny: gdy nie sklasyfikował (albo dał no_answer), a słowa są jednoznaczne — heurystyka
    const h = classifyAnswerHeuristic(userText);
    if (!classification || (classification === "no_answer" && h !== "no_answer")) classification = h;
    // jednoznaczne „nie pamiętam” / zagubienie — słowa pacjenta ważniejsze niż interpretacja modelu
    if ((h === "forgot" || h === "confused") && (classification === "forgot" || classification === "confused")) classification = h;
    if (classification === "changed_plan") {
      // zmiana planu = objazd, nie nowe zadanie; brak akcji → miejsce wymienione w odpowiedzi
      rawActions = rawActions.map((a) => {
        const o = a as { type?: unknown; args?: Record<string, unknown> };
        return o?.type === "create_task" && typeof o.args?.placeId === "string" ? { type: "add_detour", args: { placeId: o.args.placeId } } : a;
      });
      if (!rawActions.some((a) => (a as { type?: unknown })?.type === "add_detour")) {
        const placeId = placesMentioned(userText, profile)[0];
        if (placeId) rawActions.push({ type: "add_detour", args: { placeId } });
      }
    }
    if (classification === "forgot" || classification === "confused") {
      const t = interpretTemplate(profile, context, classification);
      say = t.say;
      citations = t.citations;
    }
    ev("patient_answer", { text: userText, classification });
  }
  // odpowiedź na pytanie agenta („o 12:30”) — kontekst daty i intencji z poprzedniej wypowiedzi użytkownika
  const lastMsg = history[history.length - 1];
  const agentAsked = lastMsg?.role === "assistant" && lastMsg.content.includes("?");
  const prevUserText = agentAsked ? ([...history].reverse().find((m) => m.role === "user")?.content ?? "") : "";
  const dateText = dateFromText(userText, context.now) ? userText : `${prevUserText}\n${userText}`;
  let usedPending = false;
  // odpowiedź z godziną na nasze pytanie: model często nie łączy jej z zadaniem — robi to kod
  if (
    options.pendingAction &&
    agentAsked &&
    timesFromText(userText).length > 0 &&
    !rawActions.some((a) => (a as { type?: unknown })?.type === "create_task")
  ) {
    rawActions = [...rawActions, options.pendingAction];
    usedPending = true;
  }
  rawActions = normalizeTaskDates(rawActions, dateText, context.now, mode === "morning_plan" ? localDate(context.now) : null);
  if (mode === "morning_plan" && !rawActions.some((a) => validateAction(a, profile, { now: context.now, actor }).ok)) {
    rawActions = [...rawActions, ...extractPlanHeuristic(userText, profile, context.now)];
  }
  // fakty w zapisie muszą pochodzić z prośby: bez godziny nie zapisujemy (pytamy), miejsce tylko wymienione
  const grounded: ActionValidation[] = [];
  let pendingAction: unknown;
  if (mode === "chat" || mode === "morning_plan") {
    const facts = `${prevUserText}\n${userText}`;
    rawActions = rawActions.flatMap((a) => {
      const g = groundTaskFacts(a, facts, profile);
      if (g.ok) return [g.action];
      grounded.push({ ok: false, errors: [g.reason], raw: a });
      pendingAction = a;
      const title = String((a as { args?: { title?: unknown } }).args?.title ?? "zadanie");
      const d = dateFromText(facts, context.now);
      const when = d ? ` (${DAY_NAMES_PL[isoDayOfWeek(d)]} ${Number(d.slice(8, 10))}.${d.slice(5, 7)})` : "";
      say =
        actor === "caregiver"
          ? `O której godzinie ma być „${title}”${when}? Zapiszę po podaniu godziny.`
          : `${profile.identity.preferredAddress}, o której godzinie ma być „${title}”${when}? Zapiszę, gdy poda ${honorific(profile)} godzinę.`;
      return [];
    });
  }

  citations = sanitizeCitations(citations, usedSources, profile, say, strategy, actionRefs(rawActions));

  const actions: ActionValidation[] = rawActions.map((a) => {
    const type = a && typeof a === "object" ? (a as { type?: unknown }).type : undefined;
    if (typeof type === "string" && (ACTION_TYPES as readonly string[]).includes(type) && !allowed.has(type as ActionType)) {
      return { ok: false, errors: [`akcja "${type}" niedozwolona w trybie ${mode}`], raw: a };
    }
    if (gate && typeof type === "string" && (ACTION_TYPES as readonly string[]).includes(type) && !actionIntentAllowed(type as ActionType, userText) && !actionIntentAllowed(type as ActionType, prevUserText)) {
      return { ok: false, errors: [`akcja "${type}" bez prośby użytkownika`], raw: a };
    }
    return validateAction(a, profile, { now: context.now, actor });
  });
  actions.push(...grounded);
  if (usedPending) {
    const v = actions.find((x) => x.ok && x.action.type === "create_task");
    if (v?.ok) {
      say = confirmationPrompt(profile, v.action, context.now);
      citations = actionRefs([v.action]);
    }
  }
  if (pendingAction && !actions.some((x) => x.ok)) citations = [];
  for (const v of actions) {
    if (v.ok) ev("action_proposed", { action: v.action, requiresConfirmation: v.requiresConfirmation, summary: describeAction(profile, v.action, context.now) });
    else ev("action_rejected", { action: v.raw, reason: v.errors.join("; ") });
  }

  const response: AgentResponse = { say, citations, actions: actions.flatMap((v) => (v.ok ? [v.action] : [])) };
  return {
    response,
    actions,
    toolCalls,
    events,
    history: [...history, { role: "user", content: userText }, { role: "assistant", content: say }],
    strategy,
    ...(classification ? { classification } : {}),
    ...(fallback ? { fallback } : {}),
    ...(pendingAction ? { pendingAction } : {}),
  };
}

// ---------- walidacja cytowań ----------

/** Czy ścieżka źródła wskazuje na istniejący element profilu / kontekstu / dziennika / wytycznych. */
export function isKnownSource(src: string, profile: Profile): boolean {
  const m = /^profile\.(contacts|places|routines|tasks)\[([^\]]+)\]$/.exec(src);
  if (m) return (profile[m[1] as "contacts" | "places" | "routines" | "tasks"] as { id: string }[]).some((x) => x.id === m[2]);
  return /^(profile\.(identity|medical|preferences|contacts|places|routines|tasks)|context\.\w+|log\.events(\[[^\]]+\])?|guidelines\/.+)$/.test(src);
}

/** Źródła elementów profilu wskazanych w argumentach akcji. */
export function actionRefs(actions: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const a of actions) {
    const args = a && typeof a === "object" ? (a as { args?: Record<string, unknown> }).args : undefined;
    if (!args) continue;
    if (typeof args.placeId === "string") out.push(`profile.places[${args.placeId}]`);
    if (typeof args.taskId === "string") out.push(`profile.tasks[${args.taskId}]`);
    if (typeof args.contactId === "string") out.push(`profile.contacts[${args.contactId}]`);
  }
  return out;
}

const ENTITY_SOURCE = /^profile\.(contacts|places|routines|tasks)\[([^\]]+)\]$/;

/**
 * Zostawia tylko cytowania, które wskazują na realne dane. Cytowanie konkretnego elementu profilu
 * (kontakt, miejsce, zadanie, nawyk) zostaje tylko, jeśli ten element pada w odpowiedzi — małe modele
 * wpisują źródła „na zapas”. Dokłada źródła elementów wymienionych w odpowiedzi, których model nie zacytował.
 * Gdy nic nie zostało, w trybie native — źródła użytych narzędzi (jeśli jest ich niewiele).
 */
export function sanitizeCitations(
  citations: readonly string[],
  used: ReadonlySet<string>,
  profile: Profile,
  say: string,
  strategy: "native" | "prefetch",
  /** Źródła elementów, do których odwołują się proponowane akcje (placeId, taskId, contactId). */
  referenced: readonly string[] = [],
): string[] {
  const inferred = inferCitations(say, profile);
  const mentioned = new Set([...inferred, ...referenced]);
  const kept = [...new Set(citations.map((c) => c.trim()))]
    .filter((c) => used.has(c) || isKnownSource(c, profile))
    .filter((c) => !ENTITY_SOURCE.test(c) || mentioned.has(c))
    // sama nazwa kolekcji („profile.places”) nie jest źródłem faktu
    .filter((c) => !/^profile\.(contacts|places|routines|tasks)$/.test(c));
  // odpowiedź o dzienniku → źródłem jest dziennik
  const logSources = /dziennik|alarm|zdarzen|eskalac/.test(normalizePl(say)) ? [...used].filter((u) => u.startsWith("log.events")) : [];
  const out = [...new Set([...kept, ...inferred, ...(kept.some((k) => k.startsWith("log.events")) ? [] : logSources.slice(0, 10))])];
  if (out.length === 0 && strategy === "native" && used.size > 0 && used.size <= 8) return [...used];
  return out;
}

const GENERIC_WORDS = new Set(["mieszkanie", "wizyta", "wizyte", "kupic", "odebrac", "przy", "zadanie", "kosciele", "parku"]);

/** Heurystyka „fakt bez źródła”: które elementy profilu są wymienione w tekście (z tolerancją na odmianę). */
export function inferCitations(say: string, profile: Profile): string[] {
  const text = normalizePl(say);
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  const raw = (needle: string) => needle.length >= 3 && text.includes(normalizePl(needle));
  // „jabłka” → „jabłek”, „Ewa” → „Ewy”, „bazarku” → „bazarek”: porównujemy początek słowa
  const word = (w: string) => {
    const n = normalizePl(w);
    if (n.length < 3 || GENERIC_WORDS.has(n)) return false;
    // krótkie imiona: „Ewa” → „Ewy”, „Ewie” (prefiks bez ostatniej litery, ale tylko krótkie słowa)
    if (n.length <= 4) {
      const prefix = n.slice(0, n.length - 1);
      return words.some((x) => x.startsWith(prefix) && x.length <= n.length + 2);
    }
    const prefix = n.slice(0, Math.max(4, n.length - 2));
    return words.some((x) => x.startsWith(prefix));
  };
  const anyWord = (phrase: string, min = 4) => phrase.split(/\s+/).some((w) => normalizePl(w).length >= min && word(w));
  const time = (hhmm: string) => {
    const [h, m] = hhmm.split(":");
    return new RegExp(`(^|\\D)0?${Number(h)}[:.]${m}(\\D|$)`).test(text);
  };
  const out: string[] = [];
  for (const c of profile.contacts) {
    if (word(c.name.split(/\s+/)[0] ?? c.name) || raw(c.phone)) out.push(`profile.contacts[${c.id}]`);
  }
  for (const pl of profile.places) {
    const street = (pl.address.split(",")[0] ?? "").replace(/^ul\.\s*/i, "");
    const streetName = street.replace(/[\d\s/.m]+$/i, "").trim();
    const hit =
      pl.kind === "home"
        ? raw(street) || (streetName.length >= 4 && word(streetName.split(/\s+/)[0]!)) || /\b(do )?domu\b/.test(text)
        : anyWord(pl.name, 5) || raw(street) || (pl.kind === "friend" && anyWord(pl.name, 3));
    if (hit) out.push(`profile.places[${pl.id}]`);
  }
  for (const t of profile.tasks) {
    if (t.status === "cancelled") continue;
    const pl = t.placeId ? profile.places.find((x) => x.id === t.placeId) : undefined;
    if (anyWord(t.title, 5) || (time(localTime(t.dueAt)) && (!pl || anyWord(pl.name, 5)))) out.push(`profile.tasks[${t.id}]`);
  }
  for (const r of profile.routines) if (anyWord(r.title, 4)) out.push(`profile.routines[${r.id}]`);
  if (raw(profile.identity.lastName)) out.push("profile.identity");
  if (profile.medical.medications.some((m) => raw(m.name))) out.push("profile.medical");
  return [...new Set(out)];
}

// ---------- fallbacki bez modelu ----------

/** Szablon, gdy model nie dał poprawnej odpowiedzi: przyznaj się i zaproponuj telefon do bliskiej osoby. */
export function fallbackResponse(profile: Profile, mode: AgentMode, userText = ""): { say: string; citations: string[] } {
  const addr = profile.identity.preferredAddress;
  const first = profile.contacts[0];
  if (mode === "daily_summary") return { say: "Nie udało się przygotować podsumowania. Szczegóły są w dzienniku zdarzeń.", citations: ["log.events"] };
  if (mode === "interpret_answer") {
    const c = classifyAnswerHeuristic(userText);
    if (c === "remembers" || c === "changed_plan") return { say: `Dobrze, ${addr}. Miłego dnia.`, citations: [] };
  }
  if (!first) return { say: `${addr}, nie wiem tego. Proszę poprosić kogoś obok o pomoc.`, citations: [] };
  return {
    say: `${addr}, nie wiem tego na pewno. Możemy zadzwonić do: ${first.name} (${first.relation}).`,
    citations: [`profile.contacts[${first.id}]`],
  };
}

/** Prosta klasyfikacja odpowiedzi bez modelu (fallback interpretera). */
export function classifyAnswerHeuristic(text: string): PatientAnswerClass {
  const t = normalizePl(text).trim();
  if (!t) return "no_answer";
  if (/(gdzie jestem|zgubil|boje|strach|pomocy|ratunku|nie wiem gdzie|nie poznaje|nie znam tego)/.test(t)) return "confused";
  if (/(najpierw|zamiast|jednak|zmienil|zmiana planu|wstapie|po drodze)/.test(t)) return "changed_plan";
  if (/(nie pamietam|nie wiem|zapomnial|nie mam pojecia)/.test(t) || /^nie\b/.test(t)) return "forgot";
  if (/(pamietam|wiem|oczywiscie|jasne|ide do|ide na|jade do|idziemy)/.test(t) || /^tak\b/.test(t)) return "remembers";
  return "no_answer";
}
