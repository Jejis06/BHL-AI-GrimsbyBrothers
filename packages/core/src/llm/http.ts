/**
 * Minimalny typ fetch — core nie ładuje typów DOM/Node, a fetch jest globalny w RN, przeglądarce i Node ≥ 18.
 */
export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}
export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: unknown },
) => Promise<FetchResponseLike>;

export function globalFetch(): FetchLike {
  const f = (globalThis as unknown as { fetch?: FetchLike }).fetch;
  if (!f) throw new Error("Brak globalnego fetch");
  return f.bind(globalThis) as FetchLike;
}

/** Sygnał przerwania po ms (AbortSignal.timeout, jeśli jest). */
export function timeoutSignal(ms: number): unknown {
  const AS = (globalThis as unknown as { AbortSignal?: { timeout?: (ms: number) => unknown } }).AbortSignal;
  return AS?.timeout ? AS.timeout(ms) : undefined;
}
