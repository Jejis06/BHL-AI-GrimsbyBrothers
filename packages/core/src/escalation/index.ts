import { z } from "zod";
import type { Event, Profile } from "../schema";
import type { TriggerFiring, TriggerId } from "../triggers";
import { createEvent } from "../log";
import { diffMinutes } from "../time";

/** L0 cisza · L1 pytanie · L2 przypomnienie + kierunek · L3 kontakt z opiekunem · L4 karta ICE (SPEC §6). */
export const EscalationLevelSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export type EscalationLevel = z.infer<typeof EscalationLevelSchema>;

/** Klasyfikacja odpowiedzi pacjenta na alarm (SPEC §5, rola „Interpreter odpowiedzi”). */
export const PatientAnswerClassSchema = z.enum(["remembers", "forgot", "confused", "changed_plan", "no_answer"]);
export type PatientAnswerClass = z.infer<typeof PatientAnswerClassSchema>;

export interface EscalationState {
  level: EscalationLevel;
  /** Od kiedy na tym poziomie (ISO). */
  since: string;
  trigger: TriggerId | null;
  lastPromptAt: string | null;
  attemptsAtLevel: number;
  /** Ostatnio znany stan sieci (domyślnie online). */
  network?: "online" | "offline";
  /** Zadanie / miejsce, którego dotyczy alarm (do przypomnienia L2). */
  taskId?: string;
  placeId?: string;
}

export type EscalationInput =
  | { type: "trigger"; firing: TriggerFiring; now: string }
  | { type: "answer"; answer: PatientAnswerClass; now: string }
  /** Upływ czasu — sprawdzenie timeoutów „brak odpowiedzi w X min”. */
  | { type: "tick"; now: string }
  | { type: "moving_away"; now: string }
  | { type: "network"; online: boolean; now: string }
  | { type: "reset"; now: string };

export type EscalationEffect =
  | { type: "ask"; text: string }
  | { type: "remind"; taskId?: string; placeId?: string }
  | { type: "suggest_route_home" }
  | { type: "contact_caregiver"; contactId?: string }
  | { type: "queue_message"; contactId?: string; text: string }
  | { type: "show_ice_card" }
  | { type: "speak"; text: string; loud?: boolean }
  | { type: "snooze"; minutes: number };

export interface EscalationOutput {
  state: EscalationState;
  effects: EscalationEffect[];
  /** Zdarzenia do dziennika (każde przejście poziomu). */
  events: Event[];
}

export function initialEscalationState(now: string): EscalationState {
  return { level: 0, since: now, trigger: null, lastPromptAt: null, attemptsAtLevel: 0 };
}

export interface EscalationOptions {
  /** Ile minut czekać na odpowiedź na danym poziomie, zanim wejdziemy wyżej. */
  noAnswerMin?: Partial<Record<1 | 2 | 3, number>>;
}

/** Domyślne czasy oczekiwania na reakcję (min). L4 to poziom końcowy. */
export const DEFAULT_NO_ANSWER_MIN: Record<1 | 2 | 3, number> = { 1: 3, 2: 5, 3: 10 };

/** „Pan” / „Pani” z formy zwracania się (np. „Panie Janie” → Pan, „Pani Mario” → Pani). */
export function honorific(profile: Profile): "Pan" | "Pani" {
  return /^pani\b/i.test(profile.identity.preferredAddress.trim()) ? "Pani" : "Pan";
}

/** Teksty dla pacjenta na kolejnych poziomach (krótkie zdania, bez testowania pamięci). */
export function escalationTexts(profile: Profile) {
  const addr = profile.identity.preferredAddress;
  const p = honorific(profile);
  const first = profile.contacts[0];
  return {
    ask: `${addr}, czy pamięta ${p}, dokąd ${p} idzie?`,
    morning: `Dzień dobry, ${addr}. Co ${p} dziś planuje?`,
    remind: `${addr}, pomogę ${p === "Pan" ? "Panu" : "Pani"}. Pokażę, dokąd ${p} idzie i jak wrócić do domu.`,
    contact: first ? `Dzwonię do: ${first.name}, ${first.relation}.` : "Proszę poprosić kogoś o pomoc.",
    ice: `${addr}, jestem z ${p === "Pan" ? "Panem" : "Panią"}. Proszę pokazać ten ekran komuś obok.`,
    passerby: `Dzień dobry. Ta osoba ma chorobę Alzheimera i potrzebuje pomocy. Proszę spojrzeć na ekran telefonu i zadzwonić do bliskich.`,
  };
}

/** Efekty (UI/TTS/telefon) dla danego poziomu drabiny — te same szablony, co w nextEscalation. */
export function escalationEffects(s: EscalationState, profile: Profile): EscalationEffect[] {
  const texts = escalationTexts(profile);
  const first = profile.contacts[0];
  switch (s.level) {
    case 0:
      return [];
    case 1:
      return [{ type: "ask", text: texts.ask }];
    case 2:
      return [
        { type: "remind", ...(s.taskId ? { taskId: s.taskId } : {}), ...(s.placeId ? { placeId: s.placeId } : {}) },
        { type: "suggest_route_home" },
        { type: "speak", text: texts.remind },
      ];
    case 3:
      return s.network === "offline"
        ? [{ type: "queue_message", ...(first ? { contactId: first.id } : {}), text: `${profile.identity.firstName} ${profile.identity.lastName} potrzebuje pomocy (alarm aplikacji Wracamy).` }]
        : [{ type: "contact_caregiver", ...(first ? { contactId: first.id } : {}) }, { type: "speak", text: texts.contact }];
    case 4:
      return [
        { type: "show_ice_card" },
        { type: "speak", text: texts.ice },
        { type: "speak", text: texts.passerby, loud: true },
      ];
  }
}

export interface TransitionOptions {
  /** Stan, na którym budujemy (np. z ustawionym trigger/taskId); domyślnie `from`. */
  base?: EscalationState;
  /** Efekty doklejane przed efektami poziomu (np. snooze). */
  extra?: EscalationEffect[];
}

/**
 * Przejście na wskazany poziom (czysta funkcja): nowy stan, efekty poziomu, zdarzenie escalation_level.
 * Reguła bezpieczeństwa: L3 bez sieci → od razu L4 (wiadomość do bliskich zostaje w kolejce).
 */
export function transitionTo(
  from: EscalationState,
  to: EscalationLevel,
  reason: string,
  profile: Profile,
  now: string,
  opts: TransitionOptions = {},
): EscalationOutput {
  const base = opts.base ?? from;
  const events: Event[] = [];
  let next: EscalationState = {
    ...base,
    level: to,
    since: now,
    attemptsAtLevel: 0,
    lastPromptAt: to === 1 ? now : base.lastPromptAt,
    ...(to === 0 ? { trigger: null } : {}),
  };
  if (to === 0) {
    delete next.taskId;
    delete next.placeId;
  }
  events.push(createEvent("escalation_level", { from: from.level, to, reason, trigger: base.trigger }, { now }));
  let effects = [...(opts.extra ?? []), ...escalationEffects(next, profile)];
  if (to === 3 && next.network === "offline") {
    next = { ...next, level: 4 };
    events.push(createEvent("escalation_level", { from: 3, to: 4, reason: NO_NETWORK_L3_REASON, trigger: base.trigger }, { now }));
    effects = [...effects, ...escalationEffects(next, profile)];
  }
  return { state: next, effects, events };
}

/** Powód w dzienniku dla przejścia „brak sieci na L3 → L4”. */
export const NO_NETWORK_L3_REASON = "brak sieci na L3";

/**
 * Maszyna stanów drabiny eskalacji (czysta funkcja), SPEC §6:
 * - alarm (trigger) z L0 → L1 (lub wyżej, wg suggestedLevel); T5 → pytanie poranne, bez zmiany poziomu,
 * - brak odpowiedzi w X min (tick / no_answer) → poziom wyżej,
 * - forgot → L2; confused → L3; dalsze oddalanie się na L2 → L3,
 * - L3 bez sieci → L4 (wiadomość do bliskich trafia do kolejki),
 * - remembers / changed_plan → L0 + snooze na thresholds.snoozeMin.
 * Każda zmiana poziomu → zdarzenie escalation_level w dzienniku.
 */
export function nextEscalation(
  state: EscalationState,
  input: EscalationInput,
  profile: Profile,
  opts: EscalationOptions = {},
): EscalationOutput {
  const texts = escalationTexts(profile);
  const noAnswer = { ...DEFAULT_NO_ANSWER_MIN, ...opts.noAnswerMin };
  const now = input.now;

  const go = (to: EscalationLevel, reason: string, base: EscalationState = state, extra: EscalationEffect[] = []): EscalationOutput =>
    transitionTo(state, to, reason, profile, now, { base, extra });

  const stay = (s: EscalationState = state, effects: EscalationEffect[] = []): EscalationOutput => ({ state: s, effects, events: [] });
  const up = (reason: string) => (state.level >= 4 ? stay() : go((state.level + 1) as EscalationLevel, reason));

  switch (input.type) {
    case "trigger": {
      const f = input.firing;
      if (f.trigger === "T5_morning_checkin") return stay(state, [{ type: "ask", text: texts.morning }]);
      const target = Math.max(1, f.suggestedLevel) as EscalationLevel;
      if (state.level >= target) return stay();
      const base: EscalationState = {
        ...state,
        trigger: f.trigger,
        ...(f.taskId ? { taskId: f.taskId } : {}),
        ...(f.placeId ? { placeId: f.placeId } : {}),
      };
      return go(target, `${f.trigger}: ${f.reason}`, base);
    }
    case "answer": {
      switch (input.answer) {
        case "remembers":
        case "changed_plan": {
          const minutes = profile.preferences.thresholds.snoozeMin;
          if (state.level === 0) return stay(state, [{ type: "snooze", minutes }]);
          return go(0, `odpowiedź: ${input.answer}`, state, [{ type: "snooze", minutes }]);
        }
        case "forgot":
          return state.level >= 2 ? stay() : go(2, "odpowiedź: forgot");
        case "confused":
          return state.level >= 3 ? stay() : go(3, "odpowiedź: confused");
        case "no_answer":
          return state.level === 0 ? stay() : up("brak odpowiedzi");
      }
      break;
    }
    case "tick": {
      if (state.level === 0 || state.level === 4) return stay();
      const limit = noAnswer[state.level as 1 | 2 | 3];
      return diffMinutes(state.since, now) >= limit ? up(`brak reakcji przez ${limit} min na L${state.level}`) : stay();
    }
    case "moving_away":
      return state.level === 2 ? go(3, "dalsze oddalanie się na L2") : stay();
    case "network": {
      const s: EscalationState = { ...state, network: input.online ? "online" : "offline" };
      if (!input.online && state.level === 3) return go(4, NO_NETWORK_L3_REASON, s);
      return stay(s);
    }
    case "reset":
      return state.level === 0 ? stay() : go(0, "reset");
  }
  return stay();
}
