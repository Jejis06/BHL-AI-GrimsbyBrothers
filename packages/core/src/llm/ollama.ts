/**
 * OllamaProvider — LLMProvider nad Ollama /api/chat, czysty fetch (działa w Node i na telefonie przez LAN).
 * Telefon: baseUrl = http://<ip-maca>:11434 (na Macu: OLLAMA_HOST=0.0.0.0 ollama serve).
 * Bielik w Ollama nie wspiera natywnych tool calls → 400 "does not support tools" → ToolsUnsupportedError,
 * a runAgentTurn przechodzi na tryb prefetch.
 */
import { globalFetch, timeoutSignal, type FetchLike } from "./http";
import { ToolsUnsupportedError, type ChatRequest, type ChatResponse, type LLMProvider, type LLMProviderId, type ToolCall } from "./types";

export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
export const DEFAULT_OLLAMA_MODEL = "SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0";

export interface OllamaProviderOptions {
  baseUrl?: string;
  model?: string;
  id?: LLMProviderId;
  /** Kontekst modelu (num_ctx), domyślnie 8192. */
  numCtx?: number;
  /** Czy model wspiera tool calls; false = od razu ToolsUnsupportedError (oszczędza jedno zapytanie). */
  tools?: boolean;
  fetch?: FetchLike;
}

interface OllamaChatResponse {
  model?: string;
  message?: { content?: string; tool_calls?: { id?: string; function: { name: string; arguments: Record<string, unknown> | string } }[] };
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements LLMProvider {
  readonly id: LLMProviderId;
  readonly baseUrl: string;
  readonly model: string;
  private readonly numCtx: number;
  private toolsSupported: boolean | null;
  private readonly fetchFn: FetchLike | undefined;

  constructor(opts: OllamaProviderOptions = {}) {
    this.id = opts.id ?? "ollama-lan";
    this.baseUrl = (opts.baseUrl ?? DEFAULT_OLLAMA_URL).replace(/\/+$/, "");
    this.model = opts.model ?? DEFAULT_OLLAMA_MODEL;
    this.numCtx = opts.numCtx ?? 8192;
    this.toolsSupported = opts.tools ?? null;
    this.fetchFn = opts.fetch;
  }

  private get http(): FetchLike {
    return this.fetchFn ?? globalFetch();
  }

  /** Ollama odpowiada i model jest pobrany. */
  async ready(): Promise<boolean> {
    try {
      const res = await this.http(`${this.baseUrl}/api/tags`, { signal: timeoutSignal(2500) });
      if (!res.ok) return false;
      const body = (await res.json()) as { models?: { name: string; model?: string }[] };
      const want = normalizeModelName(this.model);
      return (body.models ?? []).some((m) => normalizeModelName(m.name) === want || normalizeModelName(m.model ?? "") === want);
    } catch {
      return false;
    }
  }

  async chat(req: ChatRequest, opts: { signal?: unknown } = {}): Promise<ChatResponse> {
    if (req.tools?.length && this.toolsSupported === false) throw new ToolsUnsupportedError(this.model);
    const started = Date.now();
    const body: Record<string, unknown> = {
      model: this.model,
      stream: false,
      messages: req.messages.map((m) => {
        if (m.role === "assistant" && m.toolCalls?.length) {
          return { role: "assistant", content: m.content, tool_calls: m.toolCalls.map((tc) => ({ function: { name: tc.name, arguments: tc.arguments } })) };
        }
        if (m.role === "tool") return { role: "tool", content: m.content, ...(m.name ? { tool_name: m.name } : {}) };
        return { role: m.role, content: m.content };
      }),
      options: { temperature: req.temperature ?? 0.2, num_ctx: this.numCtx, ...(req.maxTokens ? { num_predict: req.maxTokens } : {}) },
    };
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
    }
    if (req.jsonSchema) body.format = req.jsonSchema;

    const res = await this.http(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      if (res.status === 400 && /does not support tools/i.test(text)) {
        this.toolsSupported = false;
        throw new ToolsUnsupportedError(this.model);
      }
      throw new Error(`Ollama ${res.status}: ${text.slice(0, 300)}`);
    }
    if (req.tools?.length) this.toolsSupported = true;
    const data = (await res.json()) as OllamaChatResponse;
    const toolCalls: ToolCall[] = (data.message?.tool_calls ?? []).map((tc, i) => ({
      id: tc.id ?? `call_${Date.now().toString(36)}_${i}`,
      name: tc.function.name,
      arguments: parseArgs(tc.function.arguments),
    }));
    const promptTokens = data.prompt_eval_count ?? 0;
    const completionTokens = data.eval_count ?? 0;
    return {
      text: data.message?.content ?? "",
      ...(toolCalls.length ? { toolCalls } : {}),
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
      latencyMs: Date.now() - started,
      model: data.model ?? this.model,
    };
  }
}

export function parseArgs(a: Record<string, unknown> | string | undefined): Record<string, unknown> {
  if (a === undefined) return {};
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
