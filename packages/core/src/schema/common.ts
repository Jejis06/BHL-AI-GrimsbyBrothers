import { z } from "zod";

export const IdSchema = z.string().min(1);
export const HHMMSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Oczekiwany format HH:MM");
/** ISO 8601 z offsetem; preferowany LOKALNY offset (patrz time.ts). */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();
export const LatSchema = z.number().min(-90).max(90);
export const LngSchema = z.number().min(-180).max(180);
