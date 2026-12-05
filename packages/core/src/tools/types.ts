import type { z } from "zod";
import type { AgentContext, Profile } from "../schema";
import type { JsonSchema } from "../jsonSchema";
import type { GuidelineChunk } from "./guidelines";

export const TOOL_NAMES = [
  "get_identity",
  "get_contacts",
  "get_today_plan",
  "get_current_context",
  "get_place",
  "get_route_home",
  "search_guidelines",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

/** Środowisko, na którym działają narzędzia (tylko odczyt). */
export interface ToolEnv {
  profile: Profile;
  context: AgentContext;
  guidelines?: readonly GuidelineChunk[];
}

/**
 * Wynik narzędzia. `source` = lista ścieżek do danych, np. "profile.contacts[anna]",
 * "profile.places[home]", "context.location", "guidelines/plik.md#Sekcja".
 * Konwencja: w nawiasach id elementu (nie indeks).
 */
export interface ToolResult<T = unknown> {
  tool: ToolName;
  data: T;
  source: string[];
}

export interface ToolDefinition<A extends z.ZodType = z.ZodType> {
  name: ToolName;
  /** Opis po polsku dla modelu. */
  description: string;
  argsSchema: A;
  /** JSON Schema argumentów (do llama.rn / Ollama / Gemini). */
  parameters: JsonSchema;
}

export class ToolError extends Error {
  constructor(
    readonly tool: string,
    message: string,
  ) {
    super(`${tool}: ${message}`);
    this.name = "ToolError";
  }
}
