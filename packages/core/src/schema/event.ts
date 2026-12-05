import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";

/** Typy zdarzeń czarnej skrzynki (SPEC §3). */
export const EventTypeSchema = z.enum([
  "trigger_fired",
  "prompt_shown",
  "patient_answer",
  "llm_call",
  "tool_call",
  "action_proposed",
  "action_confirmed",
  "action_rejected",
  "escalation_level",
  "location_sample",
  "sync",
  // model decyzyjny (core/decision): LLM proponuje krok drabiny, strażnik w kodzie przyjmuje lub odrzuca
  "decision_proposed",
  "decision_accepted",
  "decision_rejected",
  // tryb kryzysowy (pivot): Tłumacz, Nawigator, Łącznik, Tropiciel, Kronikarz
  "intent_classified",
  "crisis_options_shown",
  "crisis_option_chosen",
  "route_started",
  "route_arrived",
  "contact_drafted",
  "places_learned",
  "search_ranked",
  "report_generated",
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const EventSchema = z.object({
  id: IdSchema,
  ts: IsoDateTimeSchema,
  type: EventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
});
export type Event = z.infer<typeof EventSchema>;
