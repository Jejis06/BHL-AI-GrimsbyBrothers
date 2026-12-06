/**
 * Katalog modeli GGUF — JEDYNE miejsce z URL-ami do pobrania.
 *
 * speakleash publikuje dla v3.0 tylko Q8_0 i fp16 (sprawdzone na HF 2026-12-05),
 * więc Q4_K_M bierzemy z second-state (kwantyzacja tych samych wag, apache-2.0).
 *
 * Uwaga (README llama.rn): w symulatorze iOS nie ma Metala, a CPU na Apple Silicon
 * wywraca się (SIGILL) na kernelu q4_K. Dlatego domyślny jest Q8_0 — działa i w symulatorze,
 * i na telefonie. Q4_K_M wybieraj tylko na fizycznym urządzeniu.
 */
export interface ModelSpec {
  id: string;
  label: string;
  /** Repozytorium HF (do opisu w UI / DATASET). */
  repo: string;
  fileName: string;
  url: string;
  sizeBytes: number;
  quant: "Q8_0" | "Q4_K_M";
  /** false = nie uruchamiać na CPU (symulator) — patrz uwaga wyżej. */
  cpuSafe: boolean;
  note: string;
  /** "embedding" = model do Tłumacza (wektory zdań), osobny kontekst llama.rn. Domyślnie "chat". */
  kind?: "chat" | "embedding";
  /** Pooling dla modeli embeddingowych (E5 = średnia z tokenów). */
  pooling?: "mean" | "cls";
}

const hf = (repo: string, file: string) => `https://huggingface.co/${repo}/resolve/main/${file}`;

export const MODELS: ModelSpec[] = [
  {
    id: "bielik-1.5b-q8",
    label: "Bielik 1.5B v3.0 · Q8_0",
    repo: "speakleash/Bielik-1.5B-v3.0-Instruct-GGUF",
    fileName: "Bielik-1.5B-v3.0-Instruct.Q8_0.gguf",
    url: hf("speakleash/Bielik-1.5B-v3.0-Instruct-GGUF", "Bielik-1.5B-v3.0-Instruct.Q8_0.gguf"),
    sizeBytes: 1_699_568_288,
    quant: "Q8_0",
    cpuSafe: true,
    note: "Domyślny. Oficjalny plik speakleash. Działa w symulatorze i na iPhone 13 mini / 15 Pro.",
  },
  {
    id: "bielik-1.5b-q4km",
    label: "Bielik 1.5B v3.0 · Q4_K_M",
    repo: "second-state/Bielik-1.5B-v3.0-Instruct-GGUF",
    fileName: "Bielik-1.5B-v3.0-Instruct-Q4_K_M.gguf",
    url: hf("second-state/Bielik-1.5B-v3.0-Instruct-GGUF", "Bielik-1.5B-v3.0-Instruct-Q4_K_M.gguf"),
    sizeBytes: 972_797_408,
    quant: "Q4_K_M",
    cpuSafe: false,
    note: "Mniejszy i szybszy. Tylko fizyczny iPhone (Metal).",
  },
  {
    id: "bielik-4.5b-q4km",
    label: "Bielik 4.5B v3.0 · Q4_K_M",
    repo: "second-state/Bielik-4.5B-v3.0-Instruct-GGUF",
    fileName: "Bielik-4.5B-v3.0-Instruct-Q4_K_M.gguf",
    url: hf("second-state/Bielik-4.5B-v3.0-Instruct-GGUF", "Bielik-4.5B-v3.0-Instruct-Q4_K_M.gguf"),
    sizeBytes: 2_878_886_912,
    quant: "Q4_K_M",
    cpuSafe: false,
    note: "Najlepsza jakość. iPhone 15 Pro (8 GB), tylko Metal.",
  },
];

export const DEFAULT_MODEL_ID = "bielik-1.5b-q8";

/**
 * Modele embeddingowe dla Tłumacza (core: EmbeddingIntentClassifier, ADR 0003).
 * Docelowo polski mmlw-e5-small w GGUF (Osoba B konwertuje); do tego czasu wielojęzyczny e5-small.
 * Prefiks "query: " dodaje klasyfikator z core.
 */
export const EMBEDDING_MODELS: ModelSpec[] = [
  {
    id: "mmlw-e5-small-q8",
    label: "mmlw-e5-small (polski) · Q8_0",
    repo: "sdadas/mmlw-e5-small",
    fileName: "mmlw-e5-small-q8_0.gguf",
    // Brak publicznego GGUF: plik z apps/agent/scripts/convert-embedding-model.sh, wgrywany ręcznie do Documents/models/.
    url: "",
    sizeBytes: 132_440_640,
    quant: "Q8_0",
    cpuSafe: true,
    note: "Tłumacz (polski model). Wgraj plik ręcznie — skrypt konwersji w apps/agent/scripts.",
    kind: "embedding",
    pooling: "cls",
  },
  {
    id: "e5-small-q8",
    label: "multilingual-e5-small · Q8_0",
    repo: "TwinSunsLLC/multilingual-e5-small-gguf",
    fileName: "multilingual-e5-small-q8_0.gguf",
    url: hf("TwinSunsLLC/multilingual-e5-small-gguf", "multilingual-e5-small-q8_0.gguf"),
    sizeBytes: 132_439_008,
    quant: "Q8_0",
    cpuSafe: true,
    note: "Tłumacz: rozumie wypowiedź w stresie (k-NN na przykładach z core). Działa offline, ~130 MB.",
    kind: "embedding",
    pooling: "mean",
  },
];

export const DEFAULT_EMBEDDING_MODEL_ID = "mmlw-e5-small-q8";

export function getEmbeddingModel(id?: string | null): ModelSpec {
  return EMBEDDING_MODELS.find((m) => m.id === id) ?? EMBEDDING_MODELS[0]!;
}

export function getModel(id: string | null | undefined): ModelSpec {
  return MODELS.find((m) => m.id === id) ?? (MODELS.find((m) => m.id === DEFAULT_MODEL_ID) as ModelSpec);
}

/** Parametry kontekstu llama.rn. */
export const LLAMA_DEFAULTS = {
  nCtx: 4096,
  /** Wszystkie warstwy na GPU (Metal) na urządzeniu; 0 w symulatorze. */
  nGpuLayersDevice: 99,
  maxTokens: 384,
  temperature: 0.3,
};
