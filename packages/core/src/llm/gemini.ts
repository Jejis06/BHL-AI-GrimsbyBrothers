/**
 * GeminiProvider — AWARYJNY LLMProvider (chmura). Czysty fetch: działa w Node (apps/agent) i na telefonie.
 *
 * UWAGA: używać WYŁĄCZNIE z danymi syntetycznymi (np. profil Jana Kowalskiego z data/profiles).
 * Prawdziwe dane pacjenta nie mogą opuszczać urządzeń (SPEC §1, zasada 6). Kolejność awaryjna: local → ollama-lan → gemini.
 *
 * API: POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent (nagłówek x-goog-api-key).
 * Klucz: env GEMINI_API_KEY (agent) albo ustawienia aplikacji w secure storage (mobile). Nigdy w repo.
 */
import { globalFetch, type FetchLike } from "./http";
import type { ChatMessage, ChatRequest, ChatResponse, LLMProvider, ToolCall } from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fetch?: FetchLike;
}

type Part = { text?: string; functionCall?: { name: string; args?: Record<string, unknown> }; functionResponse?: { name: string; response: unknown } };

interface GeminiResponse {
  candidates?: { content?: { parts?: Part[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
  modelVersion?: string;
}

/** ChatMessage[] → Gemini {systemInstruction, contents}. */
export function toGeminiContents(messages: readonly ChatMessage[]): { systemInstruction?: { parts: Part[] }; contents: { role: "user" | "model"; parts: Part[] }[] } {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents: { role: "user" | "model"; parts: Part[] }[] = [];
  const push = (role: "user" | "model", part: Part) => {
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(part);
    else contents.push({ role, parts: [part] });
  };
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "user") push("user", { text: m.content });
    else if (m.role === "assistant") {
      if (m.content) push("model", { text: m.content });
      for (const tc of m.toolCalls ?? []) push("model", { functionCall: { name: tc.name, args: tc.arguments } });
    } else {
      let response: unknown;
      try {
        response = JSON.parse(m.content);
      } catch {
        response = { result: m.content };
      }
      push("user", { functionResponse: { name: m.name ?? "tool", response: response && typeof response === "object" ? response : { result: response } } });
    }
  }
  return { ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}), contents };
}

export class GeminiProvider implements LLMProvider {
  readonly id = "gemini" as const;
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: FetchLike | undefined;

  constructor(opts: GeminiProviderOptions) {
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? DEFAULT_GEMINI_MODEL;
    this.baseUrl = (opts.baseUrl ?? GEMINI_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = opts.fetch;
  }

  async ready(): Promise<boolean> {
    return this.apiKey.trim().length > 0;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const started = Date.now();
    const generationConfig: Record<string, unknown> = { temperature: req.temperature ?? 0.2 };
    if (req.maxTokens) generationConfig.maxOutputTokens = req.maxTokens;
    if (req.jsonSchema) {
      generationConfig.responseMimeType = "application/json";
      generationConfig.responseJsonSchema = req.jsonSchema;
    }
    const body: Record<string, unknown> = { ...toGeminiContents(req.messages), generationConfig };
    if (req.tools?.length) {
      body.tools = [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }];
    }
    const res = await (this.fetchFn ?? globalFetch())(`${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
    const data = (await res.json()) as GeminiResponse;
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p) => p.text ?? "").join("");
    const toolCalls: ToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p, i) => ({ id: `gemini_${Date.now().toString(36)}_${i}`, name: p.functionCall!.name, arguments: p.functionCall!.args ?? {} }));
    const u = data.usageMetadata ?? {};
    const promptTokens = u.promptTokenCount ?? 0;
    const completionTokens = u.candidatesTokenCount ?? 0;
    return {
      text,
      ...(toolCalls.length ? { toolCalls } : {}),
      usage: { promptTokens, completionTokens, totalTokens: u.totalTokenCount ?? promptTokens + completionTokens },
      latencyMs: Date.now() - started,
      model: data.modelVersion ?? this.model,
    };
  }
}
