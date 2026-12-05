import { z } from "zod";

export type JsonSchema = Record<string, unknown>;

/**
 * Zod → JSON Schema (bez klucza `$schema`), do narzędzi LLM i structured output.
 * `io: "input"` sprawia, że pola z wartością domyślną są opcjonalne.
 */
export function toJsonSchema(schema: z.ZodType, io: "input" | "output" = "output"): JsonSchema {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io }) as JsonSchema;
  return rest;
}
