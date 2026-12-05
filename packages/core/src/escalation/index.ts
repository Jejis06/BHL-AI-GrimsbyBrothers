import { z } from "zod";
import type { Event, Profile } from "../schema";
import type { TriggerFiring, TriggerId } from "../triggers";
import { NotImplementedError } from "../errors";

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

/**
 * Maszyna stanów drabiny eskalacji (czysta funkcja).
 * TODO(B2): przejścia wg SPEC §6 — brak odpowiedzi w X min → +1; forgot → L2;
 * confused / dalsze oddalanie na L2 → L3; brak sieci na L3 → L4; remembers/changed_plan → L0 + snooze.
 */
export function nextEscalation(state: EscalationState, input: EscalationInput, profile: Profile): EscalationOutput {
  void state;
  void input;
  void profile;
  throw new NotImplementedError("nextEscalation", "B2");
}
