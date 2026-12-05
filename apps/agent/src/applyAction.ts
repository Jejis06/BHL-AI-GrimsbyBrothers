/**
 * TYMCZASOWY adapter: zastosowanie zapisu do profilu w trybie ACP (opiekun).
 * TODO(B2): podmienić na applyAction z @kotwica/core, gdy feat/core-brain trafi do main.
 */
import { DAY_NAMES_PL, isoDayOfWeek, localDate, localTime, newId, toLocalIso, type Action, type Profile, type Task } from "@kotwica/core";

/** Akcje, które w trybie ACP zmieniają plik profilu (wymagają session/request_permission). */
export const WRITE_ACTIONS = ["create_task", "update_task_status"] as const;
export type WriteAction = Extract<Action, { type: (typeof WRITE_ACTIONS)[number] }>;

export function isWriteAction(a: Action): a is WriteAction {
  return (WRITE_ACTIONS as readonly string[]).includes(a.type);
}

export type ApplyResult = { ok: true; profile: Profile; summary: string } | { ok: false; error: string };

/** Sprawdza sensowność zapisu względem profilu (istnienie id itp.). */
export function checkWriteAction(profile: Profile, action: WriteAction): string | null {
  if (action.type === "create_task") {
    const { placeId } = action.args;
    if (placeId && !profile.places.some((p) => p.id === placeId)) return `Nieznane miejsce: ${placeId}`;
    return null;
  }
  const task = profile.tasks.find((t) => t.id === action.args.taskId);
  if (!task) return `Nieznane zadanie: ${action.args.taskId}`;
  return null;
}

/** Czytelny opis zapisu dla okna zgody w Air (po polsku). */
export function describeWriteAction(profile: Profile, action: WriteAction): string {
  if (action.type === "create_task") {
    const { title, dueAt, placeId, address, why } = action.args;
    const place = placeId ? profile.places.find((p) => p.id === placeId) : undefined;
    const day = DAY_NAMES_PL[isoDayOfWeek(localDate(dueAt))] ?? "";
    const where = place ? `${place.name} (${place.address})` : (address ?? "bez miejsca");
    return `Nowe zadanie: „${title}” — ${day} ${localDate(dueAt)} ${localTime(dueAt)}, ${where}${why ? `. Po co: ${why}` : ""}`;
  }
  const task = profile.tasks.find((t) => t.id === action.args.taskId);
  const label = action.args.status === "done" ? "wykonane" : "anulowane";
  return `Oznacz zadanie „${task?.title ?? action.args.taskId}” jako ${label}`;
}

/** Czysta funkcja: nowy profil (version+1, updatedAt) albo błąd. */
export function applyWriteAction(
  profile: Profile,
  action: WriteAction,
  opts: { now?: Date; source?: Task["source"] } = {},
): ApplyResult {
  const err = checkWriteAction(profile, action);
  if (err) return { ok: false, error: err };
  const nowIso = toLocalIso(opts.now ?? new Date());
  let tasks: Task[];
  if (action.type === "create_task") {
    const { title, dueAt, placeId, address, why } = action.args;
    const task: Task = {
      id: newId("t_"),
      title,
      dueAt,
      ...(placeId ? { placeId } : {}),
      ...(address ? { address } : {}),
      ...(why ? { why } : {}),
      source: opts.source ?? "caregiver",
      status: "planned",
      createdAt: nowIso,
    };
    tasks = [...profile.tasks, task];
  } else {
    tasks = profile.tasks.map((t) => (t.id === action.args.taskId ? { ...t, status: action.args.status } : t));
  }
  return {
    ok: true,
    profile: { ...profile, tasks, version: profile.version + 1, updatedAt: nowIso },
    summary: describeWriteAction(profile, action),
  };
}
