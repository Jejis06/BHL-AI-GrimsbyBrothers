import { EventSchema, type Event, type EventType } from "../schema";
import { toLocalIso } from "../time";

let counter = 0;

/** Prosty unikalny identyfikator bez crypto (działa w RN, Node i testach). */
export function newId(prefix = ""): string {
  counter = (counter + 1) % 1_000_000;
  const rand = Math.floor(Math.random() * 0xffffff).toString(36);
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

/** Znane kształty payloadów (pomocniczo; schemat dopuszcza dowolny rekord). */
export interface EventPayloadMap {
  trigger_fired: { trigger: string; reason: string; [k: string]: unknown };
  prompt_shown: { text: string; level?: number; [k: string]: unknown };
  patient_answer: { text?: string; classification?: string; [k: string]: unknown };
  llm_call: { provider: string; model?: string; latencyMs: number; promptTokens?: number; completionTokens?: number; [k: string]: unknown };
  tool_call: { name: string; args: unknown; source?: string[]; [k: string]: unknown };
  action_proposed: { action: unknown; requiresConfirmation: boolean; [k: string]: unknown };
  action_confirmed: { action: unknown; [k: string]: unknown };
  action_rejected: { action: unknown; reason?: string; [k: string]: unknown };
  escalation_level: { from: number; to: number; reason: string; [k: string]: unknown };
  location_sample: { lat: number; lng: number; accuracyM?: number; [k: string]: unknown };
  sync: { direction: "push" | "pull"; ok: boolean; [k: string]: unknown };
  decision_proposed: { provider: string; model?: string; latencyMs: number; proposal: unknown; [k: string]: unknown };
  decision_accepted: { provider: string; latencyMs: number; baseLevel: number; level: number; reason: string; [k: string]: unknown };
  decision_rejected: { provider: string; latencyMs: number; baseLevel: number; reason: string; [k: string]: unknown };
  intent_classified: { intent: string; method: string; confidence: number; [k: string]: unknown };
  crisis_options_shown: { options: unknown[]; [k: string]: unknown };
  crisis_option_chosen: { optionId: string; [k: string]: unknown };
  route_started: { placeId?: string; distanceM: number; mode: string; [k: string]: unknown };
  route_arrived: { placeId?: string; [k: string]: unknown };
  contact_drafted: { contactId: string; includesLocation: boolean; channel: string; [k: string]: unknown };
  places_learned: { count: number; [k: string]: unknown };
  search_ranked: { top: unknown[]; [k: string]: unknown };
  report_generated: { kind: string; [k: string]: unknown };
}

export interface CreateEventOptions {
  now?: Date | string;
  id?: string;
}

export function createEvent<T extends EventType>(
  type: T,
  payload: EventPayloadMap[T],
  opts: CreateEventOptions = {},
): Event {
  const ts = typeof opts.now === "string" ? opts.now : toLocalIso(opts.now ?? new Date());
  return EventSchema.parse({ id: opts.id ?? newId("ev_"), ts, type, payload });
}

/** Dziennik jest tylko do dopisywania: zwraca NOWĄ tablicę. */
export function appendEvent(log: readonly Event[], event: Event): Event[] {
  return [...log, event];
}
