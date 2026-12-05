import type { JsonSchema } from "../jsonSchema";

/** SPEC §7. "mock" — dodatkowo, do testów i pracy offline. */
export type LLMProviderId = "local" | "ollama-lan" | "gemini" | "mock";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatMessage {
  role: ChatRole;
  content: string;
  /** Dla role "assistant": wywołania narzędzi zaproponowane przez model. */
  toolCalls?: ToolCall[];
  /** Dla role "tool": id wywołania, na które to odpowiedź. */
  toolCallId?: string;
  /** Dla role "tool": nazwa narzędzia. */
  name?: string;
}

export interface LLMToolSpec {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: LLMToolSpec[];
  /** Wymuszenie formatu odpowiedzi (llama.rn json_schema / Ollama format). */
  jsonSchema?: JsonSchema;
  temperature?: number;
  maxTokens?: number;
}

export interface LLMUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ChatResponse {
  text: string;
  toolCalls?: ToolCall[];
  usage: LLMUsage;
  latencyMs: number;
  model?: string;
}

export interface LLMProvider {
  readonly id: LLMProviderId;
  ready(): Promise<boolean>;
  chat(req: ChatRequest): Promise<ChatResponse>;
}

/**
 * Rzucany przez provider, gdy model nie obsługuje natywnych wywołań narzędzi
 * (np. Bielik w Ollama: 400 "does not support tools"). runAgentTurn przechodzi wtedy na tryb prefetch.
 */
export class ToolsUnsupportedError extends Error {
  constructor(readonly model: string) {
    super(`Model ${model} nie wspiera narzędzi`);
    this.name = "ToolsUnsupportedError";
  }
}
