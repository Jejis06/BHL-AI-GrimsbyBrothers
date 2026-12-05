import { z } from "zod";
import { ActionSchema, type ActionValidation } from "../actions";
import { toJsonSchema } from "../jsonSchema";
import type { AgentContext, Event, Profile } from "../schema";
import type { ChatMessage, LLMProvider } from "../llm";
import type { GuidelineChunk, ToolResult } from "../tools";
import { NotImplementedError } from "../errors";

/** Odpowiedź agenta wymuszona schematem JSON (SPEC §4). */
export const AgentResponseSchema = z.object({
  /** Krótka odpowiedź po polsku (1–3 zdania). */
  say: z.string().min(1).max(600),
  /** Źródła faktów, np. "profile.tasks[t2]". */
  citations: z.array(z.string()),
  actions: z.array(ActionSchema),
});
export type AgentResponse = z.infer<typeof AgentResponseSchema>;

/** JSON Schema odpowiedzi — przekazuj jako ChatRequest.jsonSchema. */
export const AGENT_RESPONSE_JSON_SCHEMA = toJsonSchema(AgentResponseSchema);

export type ParseAgentResponseResult = { ok: true; response: AgentResponse } | { ok: false; error: string; text: string };

/** Parsuje tekst modelu (toleruje otoczkę ```json). */
export function parseAgentResponse(text: string): ParseAgentResponseResult {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let json: unknown;
  try {
    json = JSON.parse(cleaned);
  } catch (e) {
    return { ok: false, error: `Niepoprawny JSON: ${(e as Error).message}`, text };
  }
  const parsed = AgentResponseSchema.safeParse(json);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; "), text };
  return { ok: true, response: parsed.data };
}

export interface AgentTurnOptions {
  guidelines?: readonly GuidelineChunk[];
  /** Maks. liczba rund wywołań narzędzi w jednej turze. */
  maxToolRounds?: number;
  temperature?: number;
}

export interface AgentToolCallRecord {
  name: string;
  args: unknown;
  result: ToolResult | { error: string };
}

export interface AgentTurnResult {
  response: AgentResponse;
  /** Akcje po walidacji; wykonanie (i potwierdzenie) po stronie aplikacji. */
  actions: ActionValidation[];
  toolCalls: AgentToolCallRecord[];
  /** Zdarzenia do dziennika (llm_call, tool_call, action_proposed…). */
  events: Event[];
  /** Historia rozszerzona o tę turę. */
  history: ChatMessage[];
}

/**
 * Jedna tura agenta: system prompt → (tool calls → wyniki)* → AgentResponse → walidacja akcji.
 * TODO(B2): pętla narzędzi, walidacja cytowań (fakt bez źródła = błąd), fallback „Nie wiem…”.
 */
export async function runAgentTurn(
  provider: LLMProvider,
  profile: Profile,
  context: AgentContext,
  history: ChatMessage[],
  userText: string,
  options: AgentTurnOptions = {},
): Promise<AgentTurnResult> {
  void provider;
  void profile;
  void context;
  void history;
  void userText;
  void options;
  throw new NotImplementedError("runAgentTurn", "B2");
}
