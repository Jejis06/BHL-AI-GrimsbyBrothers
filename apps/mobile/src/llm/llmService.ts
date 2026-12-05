import { useSyncExternalStore } from "react";
import * as Device from "expo-device";
import { MockProvider, type ChatRequest, type ChatResponse, type LLMProvider } from "@kotwica/core";
import { LocalLlamaProvider, type LocalLlamaInfo } from "./LocalLlamaProvider";
import { LLAMA_DEFAULTS, type ModelSpec } from "./models";
import { getSelectedModel, isDownloaded, modelPath } from "./modelStore";

/**
 * Singleton lokalnego LLM: model ładowany zaraz po starcie aplikacji (startLlm w App),
 * status obserwowalny w UI (useLlmStatus). Gdy model niedostępny — MockProvider z core.
 * TODO(A2+): w kolejności awaryjnej dołożyć "ollama-lan" (pickProvider z core).
 */

export type LlmStatus = "idle" | "no-model" | "loading" | "ready" | "error";

export interface LlmState {
  status: LlmStatus;
  model: ModelSpec | null;
  loadProgress: number;
  error: string | null;
  info: LocalLlamaInfo | null;
  /** Czas pierwszej odpowiedzi po załadowaniu (checkpoint). */
  firstResponseMs: number | null;
  isSimulator: boolean;
  deviceRamBytes: number | null;
}

let state: LlmState = {
  status: "idle",
  model: null,
  loadProgress: 0,
  error: null,
  info: null,
  firstResponseMs: null,
  isSimulator: !Device.isDevice,
  deviceRamBytes: Device.totalMemory ?? null,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<LlmState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

let local: LocalLlamaProvider | null = null;

const mock = new MockProvider({
  replies: [
    JSON.stringify({
      say: "Model językowy jest niedostępny. Odpowiadam w trybie zapasowym.",
      citations: [],
      actions: [],
    }),
  ],
});

/** Ładuje wybrany (lub podany) model. Bezpieczne do wielokrotnego wywołania. */
export async function startLlm(spec?: ModelSpec): Promise<void> {
  const model = spec ?? (await getSelectedModel());
  if (local && state.model?.id === model.id && (state.status === "ready" || state.status === "loading")) return;
  if (local) {
    await local.release().catch(() => undefined);
    local = null;
  }
  if (!isDownloaded(model)) {
    set({ status: "no-model", model, error: null, info: null });
    return;
  }
  if (state.isSimulator && !model.cpuSafe) {
    set({ status: "error", model, error: `${model.quant} nie działa na CPU w symulatorze (SIGILL). Wybierz Q8_0.` });
    return;
  }
  const provider = new LocalLlamaProvider({
    modelPath: modelPath(model),
    nGpuLayers: state.isSimulator ? 0 : LLAMA_DEFAULTS.nGpuLayersDevice,
  });
  local = provider;
  set({ status: "loading", model, loadProgress: 0, error: null, info: null, firstResponseMs: null });
  try {
    await provider.load((p) => set({ loadProgress: p }));
    if (local !== provider) return; // w międzyczasie zmieniono model
    set({ status: "ready", loadProgress: 100, info: provider.info });
  } catch (e) {
    if (local === provider) local = null;
    set({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

export async function unloadLlm(): Promise<void> {
  await local?.release().catch(() => undefined);
  local = null;
  set({ status: "idle", info: null });
}

/** Provider do użycia teraz: lokalny, jeśli gotowy, inaczej Mock. */
export function getActiveProvider(): LLMProvider {
  return local && state.status === "ready" ? trackingLocal : mock;
}

/** Owijka mierząca czas pierwszej odpowiedzi. */
const trackingLocal: LLMProvider = {
  id: "local",
  ready: async () => (local ? local.ready() : false),
  chat: async (req: ChatRequest): Promise<ChatResponse> => {
    if (!local) throw new Error("Model lokalny nie jest załadowany");
    const res = await local.chat(req);
    if (state.firstResponseMs === null) set({ firstResponseMs: res.latencyMs });
    return res;
  },
};

export function getLlmState(): LlmState {
  return state;
}

export function useLlmStatus(): LlmState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}
