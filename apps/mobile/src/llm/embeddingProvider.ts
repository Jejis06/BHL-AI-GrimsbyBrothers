import { useSyncExternalStore } from "react";
import * as Device from "expo-device";
import { initLlama, type LlamaContext } from "llama.rn";
import { EmbeddingIntentClassifier, INTENT_EXAMPLES, type EmbeddingProvider } from "@kotwica/core";
import { DEFAULT_EMBEDDING_MODEL_ID, EMBEDDING_MODELS, getEmbeddingModel, type ModelSpec } from "./models";
import { isDownloaded, modelPath } from "./modelStore";

/**
 * Tłumacz — adapter EmbeddingProvider z core na llama.rn (ADR 0003).
 * Osobny, mały kontekst (embedding: true, n_ctx 512) — niezależny od modelu czatu.
 * Klasyfikacja = k-NN na przykładach z core (EmbeddingIntentClassifier). Bez modelu → słowa kluczowe (w core).
 */

export class LlamaEmbeddingProvider implements EmbeddingProvider {
  readonly id: string;
  constructor(
    private readonly ctx: LlamaContext,
    spec: ModelSpec,
  ) {
    this.id = `llama.rn:${spec.id}`;
  }

  async embed(texts: readonly string[]): Promise<number[][]> {
    const out: number[][] = [];
    // jeden kontekst = jedno zapytanie naraz
    for (const t of texts) out.push((await this.ctx.embedding(t)).embedding);
    return out;
  }
}

export type EmbeddingStatus = "idle" | "no-model" | "loading" | "ready" | "error";

export interface EmbeddingState {
  status: EmbeddingStatus;
  model: ModelSpec;
  error: string | null;
  /** Czas: wczytanie modelu, osadzenie przykładów (init), ostatnia klasyfikacja. */
  loadMs: number | null;
  initMs: number | null;
  examples: number;
  lastClassifyMs: number | null;
}

let state: EmbeddingState = {
  status: "idle",
  model: getEmbeddingModel(DEFAULT_EMBEDDING_MODEL_ID),
  error: null,
  loadMs: null,
  initMs: null,
  examples: 0,
  lastClassifyMs: null,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<EmbeddingState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

/** Pierwszy model embeddingowy, który jest na dysku (polski mmlw przed wielojęzycznym e5); inaczej domyślny. */
export function preferredEmbeddingModel(): ModelSpec {
  try {
    return EMBEDDING_MODELS.find((m) => isDownloaded(m)) ?? getEmbeddingModel(DEFAULT_EMBEDDING_MODEL_ID);
  } catch {
    return getEmbeddingModel(DEFAULT_EMBEDDING_MODEL_ID);
  }
}

let ctx: LlamaContext | null = null;
let classifier: EmbeddingIntentClassifier | null = null;
let loading: Promise<void> | null = null;

/** Wczytuje model embeddingowy i osadza przykłady intencji (raz). Bezpieczne do wielokrotnego wywołania. */
export function startEmbedding(spec: ModelSpec = preferredEmbeddingModel()): Promise<void> {
  if (classifier?.ready && state.model.id === spec.id) return Promise.resolve();
  if (loading) return loading;
  loading = (async () => {
    if (!isDownloaded(spec)) {
      set({ status: "no-model", model: spec, error: null });
      return;
    }
    set({ status: "loading", model: spec, error: null });
    try {
      const t0 = Date.now();
      await ctx?.release().catch(() => undefined);
      ctx = await initLlama({
        model: modelPath(spec),
        embedding: true,
        pooling_type: spec.pooling ?? "mean",
        n_ctx: 512,
        n_gpu_layers: Device.isDevice ? 99 : 0,
        use_mlock: false,
      });
      const loadMs = Date.now() - t0;
      const clf = new EmbeddingIntentClassifier(new LlamaEmbeddingProvider(ctx, spec));
      const t1 = Date.now();
      await clf.init();
      classifier = clf;
      set({ status: "ready", loadMs, initMs: Date.now() - t1, examples: countExamples() });
    } catch (e) {
      classifier = null;
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  })().finally(() => {
    loading = null;
  });
  return loading;
}

function countExamples(): number {
  return Object.values(INTENT_EXAMPLES).reduce((n, xs) => n + xs.length, 0);
}

/** Klasyfikator gotowy do użycia albo null (wtedy core użyje słów kluczowych). */
export function getClassifier(): EmbeddingIntentClassifier | null {
  return classifier?.ready ? classifier : null;
}

export function noteClassifyLatency(ms: number | undefined): void {
  if (ms !== undefined) set({ lastClassifyMs: ms });
}

export async function releaseEmbedding(): Promise<void> {
  classifier = null;
  await ctx?.release().catch(() => undefined);
  ctx = null;
  set({ status: "idle" });
}

export function getEmbeddingState(): EmbeddingState {
  return state;
}

export function useEmbeddingStatus(): EmbeddingState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}
