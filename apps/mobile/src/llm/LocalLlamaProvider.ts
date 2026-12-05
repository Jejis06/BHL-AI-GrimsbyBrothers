import { initLlama, type LlamaContext } from "llama.rn";
import type { ChatRequest, ChatResponse, LLMProvider, ToolCall } from "@kotwica/core";
import { LLAMA_DEFAULTS } from "./models";

/** Stop-słowa ChatML (Bielik v3 używa formatu <|im_start|> / <|im_end|>). */
const STOP_WORDS = ["<|im_end|>", "</s>", "<|endoftext|>", "<|eot_id|>"];

export interface LocalLlamaOptions {
  /** Ścieżka do pliku .gguf w katalogu dokumentów (bez file://). */
  modelPath: string;
  nCtx?: number;
  /** 99 = wszystko na Metal; 0 = CPU (symulator). */
  nGpuLayers: number;
}

export interface LocalLlamaInfo {
  gpu: boolean;
  reasonNoGPU: string;
  modelDesc: string;
  modelSizeBytes: number;
  nParams: number;
  nCtx: number;
  loadMs: number;
}

/** LLMProvider "local": llama.rn + GGUF na telefonie (SPEC §7). */
export class LocalLlamaProvider implements LLMProvider {
  readonly id = "local" as const;
  private ctx: LlamaContext | null = null;
  private loading: Promise<void> | null = null;
  info: LocalLlamaInfo | null = null;

  constructor(private readonly opts: LocalLlamaOptions) {}

  /** Ładuje model do pamięci (idempotentne). */
  load(onProgress?: (percent: number) => void): Promise<void> {
    if (this.ctx) return Promise.resolve();
    if (!this.loading) {
      const started = Date.now();
      const nCtx = this.opts.nCtx ?? LLAMA_DEFAULTS.nCtx;
      this.loading = initLlama(
        {
          model: this.opts.modelPath,
          n_ctx: nCtx,
          n_gpu_layers: this.opts.nGpuLayers,
          use_mlock: true,
        },
        onProgress,
      )
        .then((ctx) => {
          this.ctx = ctx;
          this.info = {
            gpu: ctx.gpu,
            reasonNoGPU: ctx.reasonNoGPU,
            modelDesc: ctx.model.desc,
            modelSizeBytes: ctx.model.size,
            nParams: ctx.model.nParams,
            nCtx,
            loadMs: Date.now() - started,
          };
        })
        .finally(() => {
          this.loading = null;
        });
    }
    return this.loading;
  }

  async ready(): Promise<boolean> {
    return this.ctx !== null;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const ctx = this.ctx;
    if (!ctx) throw new Error("Model lokalny nie jest załadowany");

    const messages = req.messages.map((m) => {
      if (m.role === "tool") return { role: "tool", content: m.content, tool_call_id: m.toolCallId, name: m.name };
      if (m.role === "assistant" && m.toolCalls?.length) {
        return {
          role: "assistant",
          content: m.content,
          tool_calls: m.toolCalls.map((tc) => ({
            type: "function",
            id: tc.id,
            function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
          })),
        };
      }
      return { role: m.role, content: m.content };
    });

    const hasTools = !!req.tools?.length;
    const tools = hasTools
      ? req.tools!.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }))
      : undefined;

    // Ze schematem (bez narzędzi) omijamy jinja: szablon z GGUF Bielika rzuca wyjątek
    // (widoczny jako "std::exception"), gdy llama.cpp dokleja do niego json_schema.
    // Formater ChatML z llama.cpp + gramatyka z json_schema działa (zweryfikowane w symulatorze).
    const useJinja = hasTools || !req.jsonSchema;

    const started = Date.now();
    const res = await ctx.completion({
      // pola tool_calls / tool_call_id nie są w typie wiadomości llama.rn, ale szablon jinja je obsługuje
      messages: messages as Parameters<LlamaContext["completion"]>[0]["messages"],
      n_predict: req.maxTokens ?? LLAMA_DEFAULTS.maxTokens,
      temperature: req.temperature ?? LLAMA_DEFAULTS.temperature,
      stop: STOP_WORDS,
      jinja: useJinja,
      ...(tools ? { tools, tool_choice: "auto" } : {}),
      // llama.cpp nie łączy gramatyki narzędzi z json_schema — przy narzędziach schemat odpuszczamy.
      // TODO(B2/A2): w pętli agenta: runda narzędzi bez schematu, finalna odpowiedź z jsonSchema.
      ...(req.jsonSchema && !hasTools
        ? { response_format: { type: "json_schema" as const, json_schema: { strict: true, schema: req.jsonSchema } } }
        : {}),
    });
    const latencyMs = Date.now() - started;

    const toolCalls: ToolCall[] = (res.tool_calls ?? []).map((tc, i) => {
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
      } catch {
        args = { _raw: tc.function.arguments };
      }
      return { id: tc.id ?? `call_${i}`, name: tc.function.name, arguments: args };
    });

    const promptTokens = res.timings?.prompt_n ?? res.tokens_evaluated ?? 0;
    const completionTokens = res.tokens_predicted ?? res.timings?.predicted_n ?? 0;
    return {
      text: (res.content || res.text || "").trim(),
      ...(toolCalls.length ? { toolCalls } : {}),
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
      latencyMs,
      model: this.info?.modelDesc ?? "gguf",
    };
  }

  async stop(): Promise<void> {
    await this.ctx?.stopCompletion();
  }

  async release(): Promise<void> {
    const ctx = this.ctx;
    this.ctx = null;
    this.info = null;
    await ctx?.release();
  }
}
