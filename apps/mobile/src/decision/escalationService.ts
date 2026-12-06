import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import * as Device from "expo-device";
import {
  addMinutesIso,
  createEvent,
  guardDecision,
  initialEscalationState,
  nextEscalation,
  OllamaProvider,
  requestDecision,
  toLocalIso,
  type Action,
  type AgentContext,
  type Detour,
  type EscalationEffect,
  type EscalationInput,
  type EscalationState,
  type Event,
  type GuardResult,
  type LLMProvider,
  type PatientAnswerClass,
} from "@kotwica/core";
import { appendEvents, getAppState, readJson, writeJson } from "../store/appStore";
import { getActiveProvider, getLlmState } from "../llm/llmService";
import { executeAction } from "../patient/actions";
import { showIceCard } from "../patient/iceStore";
import { queueMessage } from "../patient/outbox";
import { say } from "../tts";
import { nowIso } from "../clock";
import { getLastLocation } from "../monitoring/locationStore";
import { isContentless, isEcho } from "../llm/quality";
import { getCrisis } from "../crisis/crisisStore";

/**
 * Drabina eskalacji na telefonie wg docs/DECISION.md: „LLM proponuje, kod decyduje”.
 * Każde wejście: nextEscalation (baza) → requestDecision (tylko na pierwszym planie i gdy model gotowy)
 * → guardDecision → wykonujemy WYŁĄCZNIE g.transition.effects, a g.confirmations idą do dialogu.
 * Poziom drabiny nigdy nie jest ustalany tutaj — tylko przez nextEscalation / guardDecision.
 */

export interface EscalationUiState {
  ready: boolean;
  state: EscalationState;
  /** Efekty ostatniego przejścia — to renderuje AlarmPanel. */
  effects: EscalationEffect[];
  /** Akcje do potwierdzenia (dialog „Zgadza się?”). */
  confirmations: Action[];
  snoozedUntil: string | null;
  detour: Detour | null;
  /** Czekamy na decyzję modelu — pokazujemy „Chwileczkę…”, nie efekty bazy. */
  busy: boolean;
  last: { input: EscalationInput; result: GuardResult; askedModel: boolean; provider: string | null; ms: number } | null;
}

const FILE = "escalation.json";

let ui: EscalationUiState = {
  ready: false,
  state: initialEscalationState(toLocalIso(new Date())),
  effects: [],
  confirmations: [],
  snoozedUntil: null,
  detour: null,
  busy: false,
  last: null,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<EscalationUiState>) => {
  ui = { ...ui, ...patch };
  listeners.forEach((l) => l());
};

export function useEscalation(): EscalationUiState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => ui,
  );
}

export function getEscalation(): EscalationUiState {
  return ui;
}

function persist(): void {
  writeJson(FILE, { state: ui.state, effects: ui.effects, confirmations: ui.confirmations, snoozedUntil: ui.snoozedUntil, detour: ui.detour });
}

/** Wczytuje stan drabiny po restarcie (alarm nie znika, gdy aplikacja się zamknie). */
export async function initEscalation(): Promise<void> {
  if (ui.ready) return;
  const raw = (await readJson(FILE)) as Partial<EscalationUiState> | undefined;
  set({
    ready: true,
    ...(raw?.state ? { state: raw.state } : {}),
    effects: raw?.effects ?? [],
    confirmations: raw?.confirmations ?? [],
    snoozedUntil: raw?.snoozedUntil ?? null,
    detour: raw?.detour ?? null,
  });
}

/**
 * Limit czasu decyzji (docs/DECISION.md, „Zalecane parametry”).
 * Symulator liczy na CPU (~27 s na decyzję Bielika 1.5B): ten sam krótki limit co telefon, żeby alarm
 * nie czekał na model — po limicie wchodzi baza. Dłuższy limit do testów: ręcznie w „Model decyzyjny (test)”.
 */
export function decisionTimeoutMs(provider: LLMProvider["id"] | null): number {
  const manual = getAppState().settings.decisionTimeoutMs;
  if (manual) return manual;
  if (provider === "ollama-lan") return 8000;
  if (!Device.isDevice) return 6000;
  const ram = Device.totalMemory ?? 0;
  return ram >= 6 * 1024 ** 3 ? 6000 : 4000;
}

/**
 * Provider decyzji: lokalny model, gdy gotowy. Ollama tylko gdy użytkownik wybrał ją w ustawieniach
 * (tryb testowy z DECISION.md). W każdym innym przypadku null → sama baza.
 */
function decisionProvider(): LLMProvider | null {
  if (getLlmState().status === "ready") return getActiveProvider();
  const { settings } = getAppState();
  if (settings.provider === "ollama-lan") return new OllamaProvider({ baseUrl: settings.ollamaUrl, model: settings.ollamaModel, tools: false });
  return null;
}

function agentContext(now: string): AgentContext {
  return {
    now,
    location: getLastLocation(),
    activeTaskId: ui.state.taskId ?? null,
    detour: ui.detour,
    network: ui.state.network ?? "online",
    snoozedUntil: ui.snoozedUntil,
  };
}

/** Zdarzenie wejścia do dziennika (core loguje przejścia poziomów i decyzje, my — samo wejście). */
function inputEvent(input: EscalationInput, answerText?: string): Event | null {
  switch (input.type) {
    case "trigger":
      return createEvent("trigger_fired", { trigger: input.firing.trigger, reason: input.firing.reason, channel: "mobile" }, { now: input.now });
    case "answer":
      return createEvent("patient_answer", { classification: input.answer, ...(answerText ? { text: answerText } : {}), channel: "mobile" }, { now: input.now });
    default:
      return null;
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Przetwarza jedno wejście drabiny. Wywołania są kolejkowane (stan nie może się rozjechać). */
export function processEscalation(input: EscalationInput, opts: { answerText?: string; foreground?: boolean } = {}): Promise<GuardResult> {
  const run = queue.then(() => doProcess(input, opts));
  queue = run.catch(() => undefined);
  return run;
}

async function doProcess(input: EscalationInput, opts: { answerText?: string; foreground?: boolean }): Promise<GuardResult> {
  const started = Date.now();
  const { profile } = getAppState();
  const state = ui.state;
  const now = input.now;
  const events: Event[] = [];
  const ie = inputEvent(input, opts.answerText);
  if (ie) events.push(ie);

  const base = nextEscalation(state, input, profile);
  const foreground = opts.foreground ?? AppState.currentState === "active";
  // reset to polecenie opiekuna/DEV — bez modelu.
  // tick bez zmiany poziomu nie potrzebuje modelu (co 30 s — szkoda baterii i CPU).
  const idleTick = input.type === "tick" && base.events.length === 0;
  const provider = foreground && input.type !== "reset" && !idleTick ? decisionProvider() : null;
  let proposal = null;
  if (provider) {
    set({ busy: true });
    proposal = await requestDecision(
      provider,
      { profile, state, input, base, context: agentContext(now), ...(opts.answerText ? { answerText: opts.answerText } : {}) },
      { timeoutMs: decisionTimeoutMs(provider.id), onEvent: (e) => events.push(e) },
    );
  }
  let g = guardDecision(state, input, proposal, profile, now, { base });
  // Mały model potrafi zwrócić komunikat bez słów (np. "..."). Wtedy odrzucamy całą propozycję
  // i bierzemy wynik strażnika bez modelu (= baza + szablon). TODO(B): ta reguła powinna być w guardDecision.
  if (proposal && g.sayFromModel && (isContentless(g.say) || (opts.answerText && isEcho(g.say, opts.answerText)))) {
    const reason = isContentless(g.say) ? "komunikat modelu bez treści (filtr mobile)" : "model powtórzył słowa pacjenta (filtr mobile)";
    events.push(createEvent("decision_rejected", { provider: proposal.provider, latencyMs: proposal.latencyMs, baseLevel: base.state.level, reason }, { now }));
    g = guardDecision(state, input, null, profile, now, { base });
    g = { ...g, rejectedReason: reason, notes: [...g.notes, reason] };
  }

  // Skutki uboczne tylko z efektów strażnika.
  let snoozedUntil = ui.snoozedUntil;
  for (const e of g.transition.effects) {
    if (e.type === "snooze") snoozedUntil = addMinutesIso(now, e.minutes);
    if (e.type === "queue_message") {
      const contactId = e.contactId ?? profile.contacts[0]?.id;
      if (contactId) queueMessage({ contactId, kind: "sms", text: e.text, reason: `L${g.transition.state.level}: brak sieci` });
    }
    if (e.type === "show_ice_card" && foreground) showIceCard("escalation");
  }
  let detour = ui.detour;
  for (const a of g.autoActions) {
    if (a.type === "add_detour") {
      const place = a.args.placeId ? profile.places.find((p) => p.id === a.args.placeId) : undefined;
      detour = { ...a.args, ...(place ? { label: place.name, lat: place.lat, lng: place.lng } : {}) };
    }
    await executeAction(a);
  }
  if (g.transition.state.level === 0 && input.type === "reset") detour = null;

  appendEvents([...events, ...g.transition.events]);
  // Brak przejścia (np. tick przed upływem czasu) = brak nowych efektów → ekran zostaje bez zmian.
  const noChange = g.transition.events.length === 0 && g.transition.effects.length === 0 && g.transition.state.level === state.level;
  set({
    state: g.transition.state,
    effects: noChange ? ui.effects : g.transition.effects,
    confirmations: [...ui.confirmations, ...g.confirmations],
    snoozedUntil,
    detour,
    busy: false,
    last: { input, result: g, askedModel: !!provider, provider: provider?.id ?? null, ms: Date.now() - started },
  });
  persist();
  if (!noChange) speakEffects(g.transition.effects);
  return g;
}

/** TTS dla efektów ask / speak (głośny komunikat dla przechodnia — pełna głośność). */
function speakEffects(effects: readonly EscalationEffect[]): void {
  const texts = effects.flatMap((e) => (e.type === "ask" || e.type === "speak" ? [e.text] : []));
  if (!texts.length) return;
  say(texts.join(" "));
  appendEvents([createEvent("prompt_shown", { text: texts.join(" "), level: ui.state.level, channel: "mobile" }, { now: nowIso() })]);
}

/** Zdjęcie potwierdzenia z kolejki (po TAK/NIE w dialogu). */
export function shiftConfirmation(): void {
  set({ confirmations: ui.confirmations.slice(1) });
  persist();
}

// ---------- pomocnicze wejścia ----------

export { nowIso };

export function answer(text: string, cls: PatientAnswerClass) {
  return processEscalation({ type: "answer", answer: cls, now: nowIso() }, { answerText: text });
}

export function reset() {
  return processEscalation({ type: "reset", now: nowIso() });
}

/** Jeden timer na proces — także po fast refresh (stary moduł nie może dalej działać). */
const g = globalThis as unknown as { __kotwicaEscalationTicker?: ReturnType<typeof setInterval> };

/** Co 30 s sprawdza timeouty „brak odpowiedzi w X min” (tylko na pierwszym planie; tło = A3). */
export function startEscalationTicker(): void {
  if (g.__kotwicaEscalationTicker) clearInterval(g.__kotwicaEscalationTicker);
  g.__kotwicaEscalationTicker = setInterval(() => {
    // Pacjent jest w trybie kryzysowym (Tłumacz / Nawigator) = odpowiada; drabina nie eskaluje „brakiem odpowiedzi”.
    if (ui.state.level > 0 && !ui.busy && AppState.currentState === "active" && !getCrisis().open) {
      void processEscalation({ type: "tick", now: nowIso() });
    }
  }, 30_000);
}

/** Objazd zaakceptowany poza drabiną (np. poranny plan): przestawia cel monitoringu (SPEC §4 add_detour). */
export function setDetour(detour: Detour | null): void {
  set({ detour });
  persist();
}
