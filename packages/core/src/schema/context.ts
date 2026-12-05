import { z } from "zod";
import { IdSchema, IsoDateTimeSchema, LatSchema, LngSchema } from "./common";

export const LocationSampleSchema = z.object({
  lat: LatSchema,
  lng: LngSchema,
  accuracyM: z.number().nonnegative().optional(),
  ts: IsoDateTimeSchema,
});
export type LocationSample = z.infer<typeof LocationSampleSchema>;

/** Tymczasowy cel zaakceptowany przez pacjenta (akcja add_detour). */
export const DetourSchema = z.object({
  placeId: IdSchema.optional(),
  address: z.string().optional(),
  lat: LatSchema.optional(),
  lng: LngSchema.optional(),
  label: z.string().optional(),
  until: IsoDateTimeSchema.optional(),
});
export type Detour = z.infer<typeof DetourSchema>;

/** Bieżący stan świata, który aplikacja przekazuje do narzędzi i agenta. */
export const AgentContextSchema = z.object({
  /** Teraz, ISO z lokalnym offsetem. */
  now: IsoDateTimeSchema,
  location: LocationSampleSchema.nullable().optional(),
  activeTaskId: IdSchema.nullable().optional(),
  detour: DetourSchema.nullable().optional(),
  network: z.enum(["online", "offline"]).optional(),
  snoozedUntil: IsoDateTimeSchema.nullable().optional(),
});
export type AgentContext = z.infer<typeof AgentContextSchema>;
