/**
 * Synchronizacja telefon ↔ komputer opiekuna (SPEC §3, §9) — czyste funkcje, bez I/O.
 * Zasady: profil od opiekuna wygrywa; zadania pacjenta (source: patient) i zdarzenia dopisywane po id.
 */
import { z } from "zod";
import { EventSchema, ProfileSchema, TaskSchema, type Event, type Profile, type Task } from "../schema";

export const SYNC_API_VERSION = 1;

/** POST /tasks — zadania utworzone/zmienione przez pacjenta na telefonie. */
export const PushTasksBodySchema = z.object({ tasks: z.array(TaskSchema) });
/** POST /events — zdarzenia z dziennika telefonu. */
export const PushEventsBodySchema = z.object({ events: z.array(EventSchema) });
/** PUT /profile — pełny profil od opiekuna (panel). */
export const PutProfileBodySchema = ProfileSchema;

export const PairingInfoSchema = z.object({
  app: z.literal("kotwica"),
  apiVersion: z.number().int(),
  url: z.string(),
  token: z.string(),
});
export type PairingInfo = z.infer<typeof PairingInfoSchema>;

/** Treść kodu QR parowania: JSON z adresem serwera i tokenem. */
export function pairingPayload(url: string, token: string): string {
  return JSON.stringify({ app: "kotwica", apiVersion: SYNC_API_VERSION, url, token } satisfies PairingInfo);
}

export function parsePairingPayload(text: string): PairingInfo | null {
  try {
    const r = PairingInfoSchema.safeParse(JSON.parse(text));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export interface MergeTasksResult {
  profile: Profile;
  added: string[];
  updated: string[];
  /** Odrzucone: próba zmiany zadania opiekuna lub nieznane miejsce. */
  rejected: { id: string; reason: string }[];
}

/**
 * Dokłada zadania pacjenta do profilu opiekuna. Nowe id → dopisane; istniejące zadanie pacjenta →
 * podmienione; zadanie opiekuna → pacjent może zmienić tylko status (done/cancelled), reszta zostaje.
 * Gdy coś się zmieniło: version+1, updatedAt = now.
 */
export function mergePatientTasks(profile: Profile, incoming: readonly Task[], now: string): MergeTasksResult {
  const placeIds = new Set(profile.places.map((p) => p.id));
  const tasks = [...profile.tasks];
  const added: string[] = [];
  const updated: string[] = [];
  const rejected: MergeTasksResult["rejected"] = [];
  for (const t of incoming) {
    if (t.placeId && !placeIds.has(t.placeId)) {
      rejected.push({ id: t.id, reason: `nieznane miejsce ${t.placeId}` });
      continue;
    }
    const i = tasks.findIndex((x) => x.id === t.id);
    if (i < 0) {
      if (t.source !== "patient") {
        rejected.push({ id: t.id, reason: "nowe zadanie z telefonu musi mieć source: patient" });
        continue;
      }
      tasks.push(t);
      added.push(t.id);
      continue;
    }
    const cur = tasks[i]!;
    if (cur.source === "patient") {
      if (JSON.stringify(cur) !== JSON.stringify(t)) {
        tasks[i] = { ...t, source: "patient" };
        updated.push(t.id);
      }
    } else if (t.status !== cur.status && (t.status === "done" || t.status === "cancelled" || t.status === "active")) {
      tasks[i] = { ...cur, status: t.status };
      updated.push(t.id);
    } else if (JSON.stringify({ ...cur, status: t.status }) !== JSON.stringify(t)) {
      rejected.push({ id: t.id, reason: "zadanie opiekuna — pacjent zmienia tylko status" });
    }
  }
  const changed = added.length + updated.length > 0;
  return {
    profile: changed ? { ...profile, tasks, version: profile.version + 1, updatedAt: now } : profile,
    added,
    updated,
    rejected,
  };
}

/** Dopisuje zdarzenia po id (bez duplikatów), wynik posortowany po czasie. Dziennik tylko rośnie. */
export function mergeEvents(existing: readonly Event[], incoming: readonly Event[]): { events: Event[]; added: Event[] } {
  const seen = new Set(existing.map((e) => e.id));
  const added = incoming.filter((e) => !seen.has(e.id) && (seen.add(e.id), true));
  const events = [...existing, ...added].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  return { events, added };
}

/**
 * Profil opiekuna wygrywa: telefon przyjmuje profil z serwera, gdy ma wyższą wersję,
 * ale zachowuje własne zadania pacjenta, których serwer jeszcze nie zna.
 */
export function acceptServerProfile(local: Profile, server: Profile): Profile {
  if (server.version < local.version) return local;
  const known = new Set(server.tasks.map((t) => t.id));
  const pending = local.tasks.filter((t) => t.source === "patient" && !known.has(t.id));
  return pending.length ? { ...server, tasks: [...server.tasks, ...pending] } : server;
}
