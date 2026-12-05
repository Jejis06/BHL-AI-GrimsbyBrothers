import type { ChatRequest, ChatResponse, LLMProvider, LLMProviderId } from "./types";

export const MOCK_DEFAULT_REPLY = JSON.stringify({
  say: "Dzień dobry. Jestem tutaj, żeby pomóc. Proszę użyć kafelków na ekranie.",
  citations: [],
  actions: [],
});

export type MockReply =
  | string
  | Partial<ChatResponse>
  | ((req: ChatRequest, callIndex: number) => string | Partial<ChatResponse>);

export interface MockProviderOptions {
  /** Kolejne odpowiedzi; po wyczerpaniu powtarzana jest ostatnia. */
  replies?: MockReply[];
  id?: LLMProviderId;
  isReady?: boolean;
  latencyMs?: number;
  model?: string;
}

/** Provider z zaszytymi odpowiedziami — do testów i pracy offline (bez modelu). */
export class MockProvider implements LLMProvider {
  readonly id: LLMProviderId;
  readonly calls: ChatRequest[] = [];

  constructor(private readonly opts: MockProviderOptions = {}) {
    this.id = opts.id ?? "mock";
  }

  async ready(): Promise<boolean> {
    return this.opts.isReady ?? true;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const index = this.calls.length;
    this.calls.push(req);
    const replies = this.opts.replies ?? [];
    const reply = replies[Math.min(index, replies.length - 1)] ?? MOCK_DEFAULT_REPLY;
    const resolved = typeof reply === "function" ? reply(req, index) : reply;
    const partial: Partial<ChatResponse> = typeof resolved === "string" ? { text: resolved } : resolved;
    const text = partial.text ?? "";
    const completionTokens = Math.ceil(text.length / 4);
    const promptTokens = Math.ceil(req.messages.reduce((n, m) => n + m.content.length, 0) / 4);
    return {
      text,
      ...(partial.toolCalls ? { toolCalls: partial.toolCalls } : {}),
      usage: partial.usage ?? { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
      latencyMs: partial.latencyMs ?? this.opts.latencyMs ?? 0,
      model: partial.model ?? this.opts.model ?? "mock",
    };
  }
}
