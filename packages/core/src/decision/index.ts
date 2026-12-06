/**
 * Model decyzyjny: „LLM proponuje, kod decyduje” (SPEC §1 zasada 2, §5 rola 2, §6).
 *
 * Przepływ: wyzwalacz / odpowiedź → nextEscalation (baza, zawsze działa bez LLM)
 *   → requestDecision (LLM, timeout; null przy każdym błędzie)
 *   → guardDecision (czysta funkcja: przyjmuje albo odrzuca propozycję w granicach wyznaczonych przez kod)
 *   → efekty (UI / TTS / telefon) + akcje do potwierdzenia + zdarzenia do dziennika.
 */
import { z } from "zod";
import { ACTION_DESCRIPTIONS, ACTION_TYPES, ActionSchema, validateAction, type Action } from "../actions";
import {
  EscalationLevelSchema,
  NO_NETWORK_L3_REASON,
  PatientAnswerClassSchema,
  escalationEffects,
  nextEscalation,
  transitionTo,
  type EscalationEffect,
  type EscalationInput,
  type EscalationLevel,
  type EscalationOptions,
  type EscalationOutput,
  type EscalationState,
} from "../escalation";
import { extractJson, inferCitations, isKnownSource } from "../agent";
import { toJsonSchema } from "../jsonSchema";
import type { ChatMessage, LLMProvider, LLMProviderId } from "../llm";
import { createEvent } from "../log";
import type { AgentContext, Event, Profile } from "../schema";
import { getCurrentContext, getTodayPlan } from "../tools";
import type { TriggerId } from "../triggers";
import { DAY_NAMES_PL, diffMinutes, isoDayOfWeek, localDate, localTime } from "../time";

// ---------- schemat odpowiedzi modelu ----------

/** Decyzja modelu (structured output). */
export const LLMDecisionSchema = z.object({
  /** Klasyfikacja odpowiedzi pacjenta (jeśli była odpowiedź). */
  answerClass: PatientAnswerClassSchema.optional(),
  /** Pacjent się boi, jest zagubiony, prosi o pomoc, jest ranny. */
  distress: z.boolean(),
  /** Proponowany poziom drabiny L0–L4. */
  nextLevel: EscalationLevelSchema,
  actions: z.array(ActionSchema),
  /** 1–2 krótkie zdania do pacjenta. */
  say: z.string().max(400),
  confidence: z.number().min(0).max(1),
  /** Krótkie uzasadnienie (do dziennika). */
  reason: z.string().max(300),
  /** Źródła faktów w `say`, np. "profile.tasks[t2]". */
  citations: z.array(z.string()),
});
export type LLMDecision = z.infer<typeof LLMDecisionSchema>;
export const LLM_DECISION_JSON_SCHEMA = toJsonSchema(LLMDecisionSchema);

/**
 * Luźny wariant dla małych modeli lokalnych (Bielik 1.5B/4.5B, GBNF): poziom jako liczba 0–4,
 * akcje jako {type, args} bez dużej unii. Akcje i tak waliduje guardDecision przez validateAction.
 */
export const LLMDecisionLooseSchema = LLMDecisionSchema.extend({
  nextLevel: z.number().int().min(0).max(4),
  actions: z.array(z.object({ type: z.enum(ACTION_TYPES), args: z.record(z.string(), z.unknown()) })),
});
export const LLM_DECISION_LOOSE_JSON_SCHEMA = toJsonSchema(LLMDecisionLooseSchema);

/** Decyzja po sparsowaniu: pola kontrolne sprawdzone, akcje jeszcze surowe (waliduje je strażnik). */
export interface RawLLMDecision extends Omit<LLMDecision, "actions"> {
  actions: unknown[];
}

/** Propozycja modelu wraz z metadanymi wywołania (do dziennika). */
export interface DecisionProposal {
  decision: RawLLMDecision;
  provider: LLMProviderId;
  model?: string;
  latencyMs: number;
}

const DecisionParseSchema = z.object({
  answerClass: PatientAnswerClassSchema.nullish(),
  distress: z.boolean(),
  nextLevel: z.coerce.number().int().min(0).max(4),
  actions: z.array(z.unknown()).default([]),
  say: z.string().default(""),
  confidence: z.coerce.number().min(0).max(1),
  reason: z.string().default(""),
  citations: z.array(z.string()).default([]),
});

/** Parsuje tekst modelu do RawLLMDecision. Zły JSON / brak pól kontrolnych → null (nigdy nie rzuca). */
export function parseLLMDecision(text: string): RawLLMDecision | null {
  let json: unknown;
  try {
    json = extractJson(text);
  } catch {
    return null;
  }
  const r = DecisionParseSchema.safeParse(json);
  if (!r.success) return null;
  const { answerClass, nextLevel, ...rest } = r.data;
  return {
    ...rest,
    nextLevel: nextLevel as EscalationLevel,
    say: rest.say.trim(),
    reason: rest.reason.trim().slice(0, 300),
    citations: rest.citations.map((c) => c.trim()).filter(Boolean),
    ...(answerClass ? { answerClass } : {}),
  };
}

// ---------- prompt ----------

export interface DecisionContext {
  profile: Profile;
  state: EscalationState;
  input: EscalationInput;
  /** Bieżący stan świata (czas, lokalizacja, aktywne zadanie, objazd, sieć). */
  context: AgentContext;
  /** Wynik nextEscalation dla (state, input). Gdy brak — liczony tutaj. */
  base?: EscalationOutput;
  /** Dosłowna odpowiedź pacjenta (tekst z mowy / klawiatury), jeśli była. */
  answerText?: string;
  escalation?: EscalationOptions;
}

const LEVEL_NAMES: Record<EscalationLevel, string> = {
  0: "cisza",
  1: "pytanie do pacjenta",
  2: "przypomnienie celu i drogi do domu",
  3: "kontakt z opiekunem",
  4: "karta ICE i prośba do przechodnia",
};

const TRIGGER_NAMES: Record<TriggerId, string> = {
  T1_unknown_place: "nieznane miejsce",
  T2_moving_away: "oddalanie się od celu",
  T3_late: "spóźnienie",
  T4_night: "wyjście z domu w nocy",
  T5_morning_checkin: "poranny check-in",
};

function describeInput(input: EscalationInput, state: EscalationState): string {
  switch (input.type) {
    case "trigger":
      return `alarm ${input.firing.trigger} (${TRIGGER_NAMES[input.firing.trigger]}): ${input.firing.reason}`;
    case "answer":
      return `odpowiedź pacjenta, wstępnie: ${input.answer}`;
    case "tick":
      return `brak reakcji od ${Math.max(0, Math.round(diffMinutes(state.since, input.now)))} min`;
    case "moving_away":
      return "pacjent dalej oddala się od celu";
    case "network":
      return input.online ? "sieć wróciła" : "brak sieci";
    case "reset":
      return "reset alarmu";
  }
}

/**
 * Krótki prompt PL dla modelu decyzyjnego (Bielik 1.5B/4.5B na telefonie).
 * Fakty o pacjencie podawane są w sekcji DANE ze źródłami w nawiasach — model cytuje je w `citations`.
 */
export function buildDecisionPrompt(ctx: DecisionContext): ChatMessage[] {
  const { profile, state, input } = ctx;
  const base = ctx.base ?? nextEscalation(state, input, profile, ctx.escalation);
  const addr = profile.identity.preferredAddress;
  const env = { profile, context: ctx.context };
  const cur = getCurrentContext(env).data;
  const plan = getTodayPlan(env).data.items.filter((i) => i.status !== "done" && i.status !== "cancelled").slice(0, 5);
  const allowed = ["speak", "show_ice_card", "call_contact", "snooze_monitoring", "add_detour"] as const;

  const system = `Jesteś modułem decyzyjnym aplikacji Wracamy, która pomaga osobie z chorobą Alzheimera.
Kod zaproponował poziom alarmu. Możesz go zmienić, ale kod i tak sprawdzi Twoją decyzję.
Poziomy: ${([0, 1, 2, 3, 4] as const).map((l) => `${l} ${LEVEL_NAMES[l]}`).join("; ")}.
ZASADY:
- distress=true, gdy pacjent się boi, jest zagubiony, prosi o pomoc albo jest ranny.
- Obniżaj poziom tylko, gdy odpowiedź pacjenta jasno pokazuje, że wie, dokąd idzie. W razie wątpliwości zostaw poziom kodu.
- "say": 1–2 krótkie zdania po polsku do pacjenta, forma „${addr}”. Spokojnie. Nie testuj pamięci.
- Fakty (osoby, miejsca, zadania) bierz tylko z DANYCH. Źródło z nawiasu [...] wpisz do "citations".
- "actions" zwykle pusta lista. Dozwolone: ${allowed.map((a) => `${a} (${ACTION_DESCRIPTIONS[a]})`).join("; ")}.
- confidence 0–1: jak bardzo jesteś pewny decyzji.
Odpowiedz wyłącznie JSON:
{"answerClass":"remembers|forgot|confused|changed_plan|no_answer","distress":false,"nextLevel":${base.state.level},"actions":[],"say":"...","confidence":0.8,"reason":"...","citations":[]}`;

  const lines: string[] = [];
  lines.push("SYTUACJA");
  lines.push(`Teraz: ${DAY_NAMES_PL[isoDayOfWeek(localDate(cur.now))]} ${localTime(cur.now)}. Sieć: ${cur.network === "offline" ? "brak" : cur.network === "online" ? "jest" : "nieznana"}.`);
  lines.push(
    `Alarm: teraz L${state.level}${state.trigger ? ` (${TRIGGER_NAMES[state.trigger]})` : ""}. Zdarzenie: ${describeInput(input, state)}. Kod proponuje: L${base.state.level}.`,
  );
  if (ctx.answerText?.trim()) lines.push(`Pacjent powiedział: „${ctx.answerText.trim().slice(0, 300)}”`);
  lines.push("DANE");
  if (cur.nearestPlace)
    lines.push(`[profile.places[${cur.nearestPlace.id}]] najbliżej: ${cur.nearestPlace.name}, ${cur.nearestPlace.distanceM} m${cur.nearestPlace.inside ? " (na miejscu)" : ""}`);
  if (cur.target)
    lines.push(
      `[${cur.target.placeId ? `profile.places[${cur.target.placeId}]` : "context.target"}] cel: ${cur.target.label}${cur.target.nav ? `, ${Math.round(cur.target.nav.distanceM)} m, ${cur.target.nav.direction}` : ""}`,
    );
  if (cur.home?.nav) lines.push(`[profile.places[${cur.home.placeId}]] dom: ${Math.round(cur.home.nav.distanceM)} m, ${cur.home.nav.direction}`);
  for (const i of plan) lines.push(`[${i.source}] ${i.time} ${i.title}${i.placeName ? ` — ${i.placeName}` : ""}${i.why ? ` (${i.why})` : ""}`);
  for (const c of profile.contacts.slice(0, 3))
    lines.push(`[profile.contacts[${c.id}]] ${c.name}, ${c.relation}${c.notes ? `. ${c.notes.slice(0, 80)}` : ""}`);

  return [
    { role: "system", content: system },
    { role: "user", content: lines.join("\n") },
  ];
}

// ---------- wywołanie modelu ----------

export interface RequestDecisionOptions {
  /** Twardy limit czasu na całe wywołanie (ready + chat). */
  timeoutMs: number;
  /** Domyślnie 0.2. */
  temperature?: number;
  /** Domyślnie 220. */
  maxTokens?: number;
  /** Pełny schemat z unią akcji zamiast luźnego (domyślnie luźny — lepszy dla małych modeli). */
  strictSchema?: boolean;
  /** Odbiera zdarzenie llm_call (sukces lub błąd) do dziennika. */
  onEvent?: (e: Event) => void;
}

type Timer = (fn: () => void, ms: number) => unknown;
const timers = globalThis as unknown as { setTimeout?: Timer; clearTimeout?: (id: unknown) => void };

class DecisionTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  if (!timers.setTimeout) return p;
  let id: unknown;
  const t = new Promise<never>((_, reject) => {
    id = timers.setTimeout!(() => reject(new DecisionTimeout(`timeout ${ms} ms`)), Math.max(0, ms));
  });
  return Promise.race([p, t]).finally(() => timers.clearTimeout?.(id));
}

/**
 * Pyta model o decyzję. Zwraca null przy KAŻDYM problemie (model niegotowy, timeout, błąd providera,
 * zły JSON) — wtedy aplikacja zostaje przy bazie z nextEscalation. Nigdy nie rzuca.
 */
export async function requestDecision(
  provider: LLMProvider,
  ctx: DecisionContext,
  opts: RequestDecisionOptions,
): Promise<DecisionProposal | null> {
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const log = (payload: Record<string, unknown>) => {
    try {
      opts.onEvent?.(
        createEvent("llm_call", { provider: provider.id, latencyMs: elapsed(), purpose: "decision", ...payload }, { now: ctx.context.now }),
      );
    } catch {
      /* dziennik nie może zepsuć decyzji */
    }
  };
  try {
    const ready = await withTimeout(provider.ready(), opts.timeoutMs);
    if (!ready) {
      log({ ok: false, error: "model niegotowy" });
      return null;
    }
    const res = await withTimeout(
      provider.chat({
        messages: buildDecisionPrompt(ctx),
        jsonSchema: opts.strictSchema ? LLM_DECISION_JSON_SCHEMA : LLM_DECISION_LOOSE_JSON_SCHEMA,
        temperature: opts.temperature ?? 0.2,
        maxTokens: opts.maxTokens ?? 220,
      }),
      opts.timeoutMs - elapsed(),
    );
    const latencyMs = res.latencyMs || elapsed();
    const decision = parseLLMDecision(res.text);
    const usage = { promptTokens: res.usage.promptTokens, completionTokens: res.usage.completionTokens };
    if (!decision) {
      log({ ok: false, error: "niepoprawna odpowiedź JSON", ...(res.model ? { model: res.model } : {}), ...usage });
      return null;
    }
    log({ ok: true, ...(res.model ? { model: res.model } : {}), ...usage });
    return { decision, provider: provider.id, ...(res.model ? { model: res.model } : {}), latencyMs };
  } catch (e) {
    log({ ok: false, error: e instanceof DecisionTimeout ? "timeout" : String((e as Error)?.message ?? e) });
    return null;
  }
}

// ---------- strażnik ----------

/** Poniżej tej pewności propozycja jest ignorowana (baza deterministyczna). */
export const DECISION_MIN_CONFIDENCE = 0.5;
/** Minimalna pewność, by obniżyć poziom względem bazy (o najwyżej 1). */
export const DECISION_LOWER_MIN_CONFIDENCE = 0.7;
/** distress → co najmniej ten poziom. */
export const DISTRESS_MIN_LEVEL: EscalationLevel = 3;

export interface GuardOptions {
  /** Gotowa baza (wynik nextEscalation dla tych samych state/input) — żeby nie liczyć dwa razy. */
  base?: EscalationOutput;
  escalation?: EscalationOptions;
}

export interface RejectedAction {
  action: unknown;
  reason: string;
}

export interface GuardResult {
  /** Czy propozycja modelu (poziom) została przyjęta. false → transition = baza. */
  accepted: boolean;
  /** Ostateczne przejście: stan, efekty do wykonania, zdarzenia do dziennika (w tym decision_*). */
  transition: EscalationOutput;
  rejectedReason?: string;
  /** Baza deterministyczna (nextEscalation). */
  base: EscalationOutput;
  /** Tekst do pacjenta, który trafił do efektów ("" na L0 bez komunikatu). */
  say: string;
  /** Czy `say` pochodzi od modelu (po sprawdzeniu cytowań), czy z szablonu. */
  sayFromModel: boolean;
  citations: string[];
  /** Akcje wymagające potwierdzenia użytkownika — pokaż dialog, NIE wykonuj automatycznie. */
  confirmations: Action[];
  /** Zwalidowane akcje bez potwierdzenia, których nie da się wyrazić efektem (np. add_detour do znanego miejsca). */
  autoActions: Action[];
  rejectedActions: RejectedAction[];
  /** Uwagi strażnika (np. „say odrzucone: brak cytowania”, „snooze przycięty do 30 min”). */
  notes: string[];
}

/** Tekst komunikatu z efektów: pierwsze pytanie albo pierwszy zwykły (nie głośny) komunikat. */
function sayOf(effects: readonly EscalationEffect[]): string {
  for (const e of effects) {
    if (e.type === "ask") return e.text;
    if (e.type === "speak" && !e.loud) return e.text;
  }
  return "";
}

/** Fakt w tekście musi mieć źródło: każda cytacja istnieje, każdy wymieniony element profilu jest zacytowany. */
export function checkSayCitations(say: string, citations: readonly string[], profile: Profile): { ok: true } | { ok: false; reason: string } {
  const unknown = citations.filter((c) => !isKnownSource(c, profile));
  if (unknown.length) return { ok: false, reason: `nieznane źródła: ${unknown.join(", ")}` };
  const cited = new Set(citations);
  const missing = inferCitations(say, profile).filter((c) => !cited.has(c));
  if (missing.length) return { ok: false, reason: `fakty bez cytowania: ${missing.join(", ")}` };
  return { ok: true };
}

function snoozeMinutesSoFar(r: { minutes: number } | null): number {
  return r ? r.minutes : Infinity;
}

function isNightAlarm(state: EscalationState, input: EscalationInput, base: EscalationOutput): boolean {
  return (
    state.trigger === "T4_night" ||
    base.state.trigger === "T4_night" ||
    (input.type === "trigger" && input.firing.trigger === "T4_night")
  );
}

function isNoNetworkEscalation(base: EscalationOutput): boolean {
  return base.events.some((e) => e.type === "escalation_level" && e.payload.reason === NO_NETWORK_L3_REASON);
}

/**
 * Strażnik decyzji (czysta funkcja). Bazą jest zawsze nextEscalation(state, input, profile).
 * - proposal == null albo confidence < 0.5 → baza,
 * - podniesienie poziomu: dozwolone (distress → co najmniej L3),
 * - obniżenie: najwyżej o 1, confidence ≥ 0.7, tylko po odpowiedzi pacjenta (nie z ciszy / no_answer),
 * - NIGDY nie obniżamy: alarmu nocnego T4, przejścia „brak sieci na L3 → L4”, distress,
 * - snooze_monitoring ≤ thresholds.snoozeMin i tylko gdy ostatecznie L0 (nie przy T4 / distress),
 * - każda akcja przez validateAction; requiresConfirmation → `confirmations` (nie wykonujemy),
 * - fakty w `say` muszą mieć cytowania — inaczej szablon,
 * - zdarzenia: decision_proposed + decision_accepted | decision_rejected (+ action_proposed / action_rejected).
 */
export function guardDecision(
  state: EscalationState,
  input: EscalationInput,
  proposal: DecisionProposal | null,
  profile: Profile,
  now: string,
  opts: GuardOptions = {},
): GuardResult {
  const base = opts.base ?? nextEscalation(state, input, profile, opts.escalation);
  const baseLevel = base.state.level;

  const baseResult = (rejectedReason: string, extraEvents: Event[] = []): GuardResult => ({
    accepted: false,
    transition: { ...base, events: [...base.events, ...extraEvents] },
    rejectedReason,
    base,
    say: sayOf(base.effects),
    sayFromModel: false,
    citations: [],
    confirmations: [],
    autoActions: [],
    rejectedActions: [],
    notes: [],
  });

  // Brak modelu (ładuje się, timeout, tło na iOS) — czysta baza, bez dodatkowych zdarzeń.
  if (!proposal) return baseResult("brak propozycji modelu");

  const d = proposal.decision;
  const meta = { provider: proposal.provider, latencyMs: proposal.latencyMs };
  const proposed = createEvent(
    "decision_proposed",
    { ...meta, ...(proposal.model ? { model: proposal.model } : {}), proposal: d, baseLevel },
    { now },
  );
  const reject = (reason: string): GuardResult =>
    baseResult(reason, [proposed, createEvent("decision_rejected", { ...meta, baseLevel, reason }, { now })]);

  if (!(d.confidence >= DECISION_MIN_CONFIDENCE)) return reject(`niska pewność modelu (${d.confidence})`);

  // 1) akcje: whitelist + walidacja względem profilu
  const confirmations: Action[] = [];
  const autoActions: Action[] = [];
  const rejectedActions: RejectedAction[] = [];
  const notes: string[] = [];
  let escalateLevel = -1;
  let snoozeRequest: { action: Action; minutes: number } | null = null;
  let showIce = false;
  const speakTexts: string[] = [];

  for (const raw of d.actions) {
    const v = validateAction(raw, profile, { now, actor: "patient" });
    if (!v.ok) {
      rejectedActions.push({ action: raw, reason: v.errors.join("; ") });
      continue;
    }
    const a = v.action;
    switch (a.type) {
      case "escalate":
        escalateLevel = Math.max(escalateLevel, a.args.level);
        break;
      case "snooze_monitoring":
        snoozeRequest = { action: a, minutes: Math.min(snoozeMinutesSoFar(snoozeRequest), a.args.minutes) };
        break;
      case "show_ice_card":
        showIce = true;
        break;
      case "speak": {
        const c = checkSayCitations(a.args.text, d.citations, profile);
        if (c.ok) speakTexts.push(a.args.text);
        else rejectedActions.push({ action: a, reason: `speak: ${c.reason}` });
        break;
      }
      default:
        (v.requiresConfirmation ? confirmations : autoActions).push(a);
    }
  }

  // 2) poziom: asymetria — w górę swobodnie, w dół ostrożnie
  let level = Math.max(d.nextLevel, escalateLevel) as EscalationLevel;
  if (d.distress) level = Math.max(level, DISTRESS_MIN_LEVEL) as EscalationLevel;
  const night = isNightAlarm(state, input, base);
  const noNetwork = isNoNetworkEscalation(base);

  if (level < baseLevel) {
    if (night) return reject("nie wolno obniżyć alarmu nocnego (T4)");
    if (noNetwork) return reject("nie wolno obniżyć przejścia „brak sieci na L3 → L4”");
    if (d.distress) return reject("nie wolno obniżyć poziomu przy distress");
    if (baseLevel - level > 1) return reject(`obniżenie o ${baseLevel - level} poziomy (dozwolone najwyżej o 1)`);
    if (d.confidence < DECISION_LOWER_MIN_CONFIDENCE) return reject(`obniżenie wymaga pewności ≥ ${DECISION_LOWER_MIN_CONFIDENCE}`);
    if (input.type !== "answer" || input.answer === "no_answer") return reject("obniżenie tylko na podstawie odpowiedzi pacjenta");
  }
  if (input.type === "answer" && d.answerClass && d.answerClass !== input.answer)
    notes.push(`model klasyfikuje odpowiedź jako ${d.answerClass} (kod: ${input.answer})`);

  // 3) przejście
  let transition: EscalationOutput;
  if (level === baseLevel) {
    transition = { state: base.state, effects: [...base.effects], events: [...base.events] };
  } else if (level === state.level) {
    // np. kod chciał L3, model (pewny, po odpowiedzi) zostaje na L2: bez zmiany poziomu, ponawiamy efekty
    const s: EscalationState = { ...base.state, level, since: state.since, attemptsAtLevel: state.attemptsAtLevel, lastPromptAt: state.lastPromptAt };
    transition = { state: s, effects: escalationEffects(s, profile), events: [] };
  } else {
    transition = transitionTo(state, level, `decyzja modelu: ${d.reason || "bez uzasadnienia"}`, profile, now, { base: base.state });
  }

  // 4) snooze: tylko na L0, nie przy T4 / distress, przycięty do snoozeMin
  if (snoozeRequest) {
    const max = profile.preferences.thresholds.snoozeMin;
    if (transition.state.level !== 0 || night || d.distress) {
      rejectedActions.push({ action: snoozeRequest.action, reason: "wyciszenie niedozwolone przy aktywnym alarmie, T4 lub distress" });
    } else {
      const minutes = Math.min(snoozeRequest.minutes, max);
      if (minutes < snoozeRequest.minutes) notes.push(`snooze przycięty z ${snoozeRequest.minutes} do ${minutes} min`);
      const existing = transition.effects.find((e): e is Extract<EscalationEffect, { type: "snooze" }> => e.type === "snooze");
      const final = Math.min(minutes, existing?.minutes ?? minutes);
      transition = { ...transition, effects: [{ type: "snooze", minutes: final }, ...transition.effects.filter((e) => e.type !== "snooze")] };
    }
  }

  // 5) karta ICE na życzenie modelu
  if (showIce && !transition.effects.some((e) => e.type === "show_ice_card"))
    transition = { ...transition, effects: [...transition.effects, { type: "show_ice_card" }] };

  // 6) say: fakty muszą mieć źródła, inaczej szablon
  let sayFromModel = false;
  let citations: string[] = [];
  if (d.say) {
    const c = checkSayCitations(d.say, d.citations, profile);
    if (c.ok) {
      sayFromModel = true;
      citations = [...new Set(d.citations)];
      let replaced = false;
      const effects = transition.effects.map((e): EscalationEffect => {
        if (replaced) return e;
        if (e.type === "ask" || (e.type === "speak" && !e.loud)) {
          replaced = true;
          return { ...e, text: d.say };
        }
        return e;
      });
      transition = { ...transition, effects: replaced ? effects : [...effects, { type: "speak", text: d.say }] };
    } else {
      notes.push(`say odrzucone (${c.reason}) — użyto szablonu`);
    }
  }
  for (const text of speakTexts) transition = { ...transition, effects: [...transition.effects, { type: "speak", text }] };

  // 7) dziennik
  const events: Event[] = [proposed];
  for (const r of rejectedActions) events.push(createEvent("action_rejected", { action: r.action, reason: r.reason, by: "llm" }, { now }));
  for (const a of confirmations) events.push(createEvent("action_proposed", { action: a, requiresConfirmation: true, by: "llm" }, { now }));
  for (const a of autoActions) events.push(createEvent("action_proposed", { action: a, requiresConfirmation: false, by: "llm" }, { now }));
  events.push(
    createEvent(
      "decision_accepted",
      { ...meta, baseLevel, level: transition.state.level, reason: d.reason, confidence: d.confidence, distress: d.distress, notes },
      { now },
    ),
  );
  transition = { ...transition, events: [...transition.events, ...events] };

  return {
    accepted: true,
    transition,
    base,
    say: sayOf(transition.effects),
    sayFromModel,
    citations,
    confirmations,
    autoActions,
    rejectedActions,
    notes,
  };
}
