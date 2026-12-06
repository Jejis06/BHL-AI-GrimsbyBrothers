import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { acceptServerProfile, createEvent, parsePairingPayload, ProfileSchema, SYNC_API_VERSION, type PairingInfo } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, getAppState, readJson, setProfile, writeJson } from "../store/appStore";

/**
 * Synchronizacja z komputerem opiekuna w LAN (docs/sync-api.md). Telefon działa sam; gdy serwer odpowiada na /health:
 * POST /events (od ostatniej udanej synchronizacji) → POST /tasks → GET /profile + acceptServerProfile.
 * Adres i token w secure storage. Co 5 minut i przy starcie.
 */

const PAIR_KEY = "kotwica.pairing";
const STATE_FILE = "sync.json";
const EVERY_MS = 5 * 60_000;
const TIMEOUT_MS = 4000;

export interface SyncState {
  paired: { url: string } | null;
  running: boolean;
  lastSyncAt: string | null;
  /** Znacznik czasu ostatniego wysłanego zdarzenia (informacyjnie). */
  pushedUntil: string | null;
  /**
   * Ile zdarzeń z lokalnego dziennika (append-only) już wysłano. Po liczbie, nie po czasie: symulacja GPX
   * ma znaczniki z innego dnia, a filtr „ts >= ostatni” gubił potem zdarzenia z czasem rzeczywistym.
   */
  pushedCount: number;
  lastError: string | null;
  lastResult: string | null;
}

let st: SyncState = { paired: null, running: false, lastSyncAt: null, pushedUntil: null, pushedCount: 0, lastError: null, lastResult: null };
let pairing: PairingInfo | null = null;
const listeners = new Set<() => void>();
const set = (patch: Partial<SyncState>) => {
  st = { ...st, ...patch };
  listeners.forEach((l) => l());
};
const persist = () => writeJson(STATE_FILE, { lastSyncAt: st.lastSyncAt, pushedUntil: st.pushedUntil, pushedCount: st.pushedCount });

export function useSync(): SyncState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => st,
  );
}

/** Wklejony tekst z QR → zapis. Zwraca komunikat błędu albo null. */
export async function pairFromText(text: string): Promise<string | null> {
  // iOS zamienia " na „ ” “ (smart quotes) przy wpisywaniu — wtedy JSON z kodu QR się nie parsuje.
  const normalized = text.trim().replace(/[“”„‟″«»]/g, '"').replace(/[‘’‚‛]/g, "'");
  const info = parsePairingPayload(normalized);
  if (!info) return "To nie jest kod parowania aplikacji Wracamy.";
  if (info.apiVersion !== SYNC_API_VERSION) return `Inna wersja API (${info.apiVersion}).`;
  await SecureStore.setItemAsync(PAIR_KEY, JSON.stringify(info));
  pairing = info;
  set({ paired: { url: info.url }, lastError: null, pushedUntil: null, pushedCount: 0 });
  persist();
  void syncNow();
  return null;
}

export async function unpair(): Promise<void> {
  await SecureStore.deleteItemAsync(PAIR_KEY).catch(() => undefined);
  pairing = null;
  set({ paired: null, lastResult: null, lastError: null });
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  if (!pairing) throw new Error("brak parowania");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(`${pairing.url.replace(/\/$/, "")}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${pairing.token}`, "content-type": "application/json", ...(init.headers ?? {}) },
    });
  } finally {
    clearTimeout(t);
  }
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await call(path, init);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

let inFlight: Promise<boolean> | null = null;

/** Jeden cykl synchronizacji. Zwraca true, gdy się udał. Bez serwera — cicho kończy (tryb terenowy). */
export function syncNow(): Promise<boolean> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    if (!pairing) return false;
    set({ running: true });
    try {
      const health = await call("/health").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!health?.ok) {
        set({ lastError: "Komputer opiekuna poza zasięgiem" });
        return false;
      }
      const { events, profile } = getAppState();
      const since = st.pushedUntil;
      // dziennik wyczyszczony lokalnie → wyślij od początku (serwer pomija duplikaty po id)
      const from = st.pushedCount <= events.length ? st.pushedCount : 0;
      const toPush = events.slice(from);
      const sentCount = events.length;
      const pushed = { added: 0 };
      for (let i = 0; i < toPush.length || i === 0; i += 400) {
        const r = await json<{ added: number }>("/events", { method: "POST", body: JSON.stringify({ events: toPush.slice(i, i + 400) }) });
        pushed.added += r.added;
      }
      const until = toPush.reduce<string | null>((m, e) => (!m || e.ts > m ? e.ts : m), since);

      const tasks = profile.tasks;
      const t = tasks.length
        ? await json<{ added: unknown[] | number; updated: unknown[] | number; rejected: unknown[] | number }>("/tasks", { method: "POST", body: JSON.stringify({ tasks }) })
        : { added: 0, updated: 0, rejected: 0 };
      // serwer zwraca listy id (docs/sync-api.md mówi o liczbach) — liczymy jedno i drugie
      const n = (v: unknown[] | number) => (Array.isArray(v) ? v.length : v);
      const tAdded = n(t.added);
      const tUpdated = n(t.updated);

      const raw = await json<unknown>("/profile");
      const parsed = ProfileSchema.safeParse(raw);
      let pulled = false;
      if (parsed.success) {
        const local = getAppState().profile;
        const merged = acceptServerProfile(local, parsed.data);
        if (JSON.stringify(merged) !== JSON.stringify(local)) {
          setProfile(merged);
          pulled = true;
        }
      }
      const now = nowIso();
      const rejected = n(t.rejected);
      const result = `wysłano ${pushed.added} zdarzeń, zadania: nowe ${tAdded}, zmienione ${tUpdated}${rejected ? `, odrzucone ${rejected}` : ""}${pulled ? ", profil zaktualizowany" : ""}`;
      appendEvents([
        createEvent("sync", { direction: "push", ok: true, events: pushed.added, tasksAdded: tAdded, tasksUpdated: tUpdated, channel: "mobile" }, { now }),
        createEvent("sync", { direction: "pull", ok: parsed.success, profileUpdated: pulled, channel: "mobile" }, { now }),
      ]);
      set({ lastSyncAt: now, pushedUntil: until, pushedCount: sentCount, lastError: null, lastResult: result });
      persist();
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ lastError: msg });
      appendEvents([createEvent("sync", { direction: "push", ok: false, error: msg, channel: "mobile" }, { now: nowIso() })]);
      return false;
    } finally {
      set({ running: false });
    }
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

const G = globalThis as unknown as { __kotwicaSyncTimer?: ReturnType<typeof setInterval> };

/** Start: wczytuje parowanie i stan, synchronizuje od razu i co 5 minut. */
export async function initSync(): Promise<void> {
  const saved = (await readJson(STATE_FILE)) as { lastSyncAt?: string | null; pushedUntil?: string | null; pushedCount?: number } | null;
  const raw = await SecureStore.getItemAsync(PAIR_KEY).catch(() => null);
  pairing = raw ? parsePairingPayload(raw) : null;
  set({ paired: pairing ? { url: pairing.url } : null, lastSyncAt: saved?.lastSyncAt ?? null, pushedUntil: saved?.pushedUntil ?? null, pushedCount: saved?.pushedCount ?? 0 });
  if (G.__kotwicaSyncTimer) clearInterval(G.__kotwicaSyncTimer);
  G.__kotwicaSyncTimer = setInterval(() => void syncNow(), EVERY_MS);
  void syncNow();
}
