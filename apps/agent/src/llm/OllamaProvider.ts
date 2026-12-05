/**
 * OllamaProvider — LLMProvider z @kotwica/core nad lokalnym Ollama (/api/chat).
 *
 * Model z env KOTWICA_MODEL (domyślnie Bielik 4.5B v3 z biblioteki Ollama).
 * Adres z env OLLAMA_HOST / KOTWICA_OLLAMA_URL (domyślnie http://localhost:11434).
 *
 * Bielik może nie wspierać natywnych tool calls w Ollama — wtedy Ollama zwraca
 * 400 "does not support tools". Rzucamy wtedy ToolsUnsupportedError, a pętla agenta
 * przechodzi na tryb „prefetch” (wyniki narzędzi wklejane jako wiadomości).
 */
import type { ChatRequest, ChatResponse, LLMProvider, LLMProviderId, ToolCall } from "@kotwica/core";

export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
export const DEFAULT_OLLAMA_MODEL = "SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0";

export class ToolsUnsupportedError extends Error {
  constructor(model: string) {
    super(`Model ${model} nie wspiera narzędzi w Ollama`);
    this.name = "ToolsUnsupportedError";
  }
}

export interface OllamaProviderOptions {
  baseUrl?: string;
  model?: string;
  id?: LLMProviderId;
  /** Kontekst modelu (num_ctx). */
  numCtx?: number;
}

export interface ChatCallOptions {
  signal?: AbortSignal;
}

interface OllamaToolCall {
  id?: string;
  function: { name: string; arguments: Record<string, unknown> | string };
}

interface OllamaChatResponse {
  model: string;
  message: { role: string; content: string; tool_calls?: OllamaToolCall[] };
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements LLMProvider {
  readonly id: LLMProviderId;
  readonly baseUrl: string;
  readonly model: string;
  private readonly numCtx: number;

  constructor(opts: OllamaProviderOptions = {}) {
    this.id = opts.id ?? "ollama-lan";
    this.baseUrl = (opts.baseUrl ?? DEFAULT_OLLAMA_URL).replace(/\/+$/, "");
    this.model = opts.model ?? DEFAULT_OLLAMA_MODEL;
    this.numCtx = opts.numCtx ?? 8192;
  }

  static fromEnv(env: Record<string, string | undefined> = process.env): OllamaProvider {
    const host = env.KOTWICA_OLLAMA_URL ?? env.OLLAMA_HOST;
    return new OllamaProvider({
      baseUrl: host ? (host.startsWith("http") ? host : `http://${host}`) : DEFAULT_OLLAMA_URL,
      model: env.KOTWICA_MODEL || DEFAULT_OLLAMA_MODEL,
    });
  }

  /** Ollama działa i model jest pobrany. */
  async ready(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(2000) });
      if (!res.ok) return false;
      const body = (await res.json()) as { models?: { name: string; model?: string }[] };
      const want = normalizeModelName(this.model);
      return (body.models ?? []).some((m) => normalizeModelName(m.name) === want || normalizeModelName(m.model ?? "") === want);
    } catch {
      return false;
    }
  }

  async chat(req: ChatRequest, opts: ChatCallOptions = {}): Promise<ChatResponse> {
    const started = Date.now();
    const body: Record<string, unknown> = {
      model: this.model,
      stream: false,
      messages: req.messages.map((m) => {
        if (m.role === "assistant" && m.toolCalls?.length) {
          return {
            role: "assistant",
            content: m.content,
            tool_calls: m.toolCalls.map((tc) => ({ function: { name: tc.name, arguments: tc.arguments } })),
          };
        }
        if (m.role === "tool") return { role: "tool", content: m.content, ...(m.name ? { tool_name: m.name } : {}) };
        return { role: m.role, content: m.content };
      }),
      options: {
        temperature: req.temperature ?? 0.2,
        num_ctx: this.numCtx,
        ...(req.maxTokens ? { num_predict: req.maxTokens } : {}),
      },
    };
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
    }
    if (req.jsonSchema) body.format = req.jsonSchema;

    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      if (res.status === 400 && /does not support tools/i.test(text)) throw new ToolsUnsupportedError(this.model);
      throw new Error(`Ollama ${res.status}: ${text.slice(0, 300)}`);
    }
    const data = (await res.json()) as OllamaChatResponse;
    const toolCalls: ToolCall[] = (data.message.tool_calls ?? []).map((tc, i) => ({
      id: tc.id ?? `call_${Date.now().toString(36)}_${i}`,
      name: tc.function.name,
      arguments: parseArgs(tc.function.arguments),
    }));
    const promptTokens = data.prompt_eval_count ?? 0;
    const completionTokens = data.eval_count ?? 0;
    return {
      text: data.message.content ?? "",
      ...(toolCalls.length ? { toolCalls } : {}),
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
      latencyMs: Date.now() - started,
      model: data.model ?? this.model,
    };
  }
}

function parseArgs(a: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof a !== "string") return a ?? {};
  try {
    const v = JSON.parse(a) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function normalizeModelName(name: string): string {
  const n = name.toLowerCase();
  return n.includes(":") ? n : `${n}:latest`;
}
