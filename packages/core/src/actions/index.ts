import { z } from "zod";
import { IdSchema, IsoDateTimeSchema, type Event, type Profile, type Task } from "../schema";
import { EscalationLevelSchema } from "../escalation";
import { createEvent, newId } from "../log";
import { DAY_NAMES_PL, addDays, diffMinutes, isoDayOfWeek, localDate, localTime } from "../time";

// ---------- argumenty akcji (SPEC §4) ----------

export const CreateTaskArgsSchema = z.object({
  title: z.string().min(1).max(120),
  dueAt: IsoDateTimeSchema,
  placeId: IdSchema.optional(),
  address: z.string().optional(),
  why: z.string().optional(),
});
export const UpdateTaskStatusArgsSchema = z.object({
  taskId: IdSchema,
  status: z.enum(["done", "cancelled"]),
});
export const AddDetourArgsSchema = z
  .object({
    placeId: IdSchema.optional(),
    address: z.string().optional(),
    until: IsoDateTimeSchema.optional(),
  })
  .refine((a) => a.placeId || a.address, { message: "Podaj placeId albo address" });
export const SnoozeMonitoringArgsSchema = z.object({ minutes: z.number().int().min(1).max(240) });
export const EscalateArgsSchema = z.object({ level: EscalationLevelSchema, reason: z.string().min(1) });
export const ShowIceCardArgsSchema = z.object({});
export const CallContactArgsSchema = z.object({ contactId: IdSchema });
export const SpeakArgsSchema = z.object({ text: z.string().min(1).max(500) });

// ---------- akcje: discriminated union ----------

export const CreateTaskActionSchema = z.object({ type: z.literal("create_task"), args: CreateTaskArgsSchema });
export const UpdateTaskStatusActionSchema = z.object({ type: z.literal("update_task_status"), args: UpdateTaskStatusArgsSchema });
export const AddDetourActionSchema = z.object({ type: z.literal("add_detour"), args: AddDetourArgsSchema });
export const SnoozeMonitoringActionSchema = z.object({ type: z.literal("snooze_monitoring"), args: SnoozeMonitoringArgsSchema });
export const EscalateActionSchema = z.object({ type: z.literal("escalate"), args: EscalateArgsSchema });
export const ShowIceCardActionSchema = z.object({ type: z.literal("show_ice_card"), args: ShowIceCardArgsSchema });
export const CallContactActionSchema = z.object({ type: z.literal("call_contact"), args: CallContactArgsSchema });
export const SpeakActionSchema = z.object({ type: z.literal("speak"), args: SpeakArgsSchema });

export const ActionSchema = z.discriminatedUnion("type", [
  CreateTaskActionSchema,
  UpdateTaskStatusActionSchema,
  AddDetourActionSchema,
  SnoozeMonitoringActionSchema,
  EscalateActionSchema,
  ShowIceCardActionSchema,
  CallContactActionSchema,
  SpeakActionSchema,
]);

export type Action = z.infer<typeof ActionSchema>;
export type ActionType = Action["type"];
export type ActionOf<T extends ActionType> = Extract<Action, { type: T }>;

export const ACTION_TYPES = [
  "create_task",
  "update_task_status",
  "add_detour",
  "snooze_monitoring",
  "escalate",
  "show_ice_card",
  "call_contact",
  "speak",
] as const satisfies readonly ActionType[];

/** Polityka potwierdzeń (SPEC §4). */
export type ConfirmationPolicy = "always" | "never" | "if_unknown_place";

export const ACTION_CONFIRMATION: Record<ActionType, ConfirmationPolicy> = {
  create_task: "always",
  update_task_status: "always",
  add_detour: "if_unknown_place",
  snooze_monitoring: "never",
  escalate: "never",
  show_ice_card: "never",
  call_contact: "always",
  speak: "never",
};

export const ACTION_DESCRIPTIONS: Record<ActionType, string> = {
  create_task: "Nowe zadanie pacjenta (title, dueAt, placeId lub address, why). Wymaga potwierdzenia.",
  update_task_status: "Oznacza zadanie jako wykonane (done) lub anulowane (cancelled). Wymaga potwierdzenia.",
  add_detour: "Tymczasowy cel (placeId lub address, until). Potwierdzenie, jeśli miejsce jest nieznane.",
  snooze_monitoring: "Wycisza wyzwalacze na podaną liczbę minut.",
  escalate: "Podnosi poziom eskalacji (level 0–4, reason).",
  show_ice_card: "Pokazuje pełnoekranową kartę ICE.",
  call_contact: "Dzwoni do bliskiej osoby (contactId). Wymaga potwierdzenia.",
  speak: "Czyta tekst na głos (TTS).",
};

/** Czy akcja wymaga potwierdzenia użytkownika przed wykonaniem. */
export function requiresConfirmation(action: Action, profile?: Profile): boolean {
  const policy = ACTION_CONFIRMATION[action.type];
  if (policy === "always") return true;
  if (policy === "never") return false;
  // if_unknown_place (add_detour)
  if (action.type !== "add_detour") return true;
  const placeId = action.args.placeId;
  return !placeId || !profile?.places.some((p) => p.id === placeId);
}

export type ActionValidation =
  | { ok: true; action: Action; requiresConfirmation: boolean }
  | { ok: false; errors: string[]; raw: unknown };

/** Kto wykonuje akcję: pacjent (telefon) czy opiekun (panel / ACP). */
export type Actor = "patient" | "caregiver";

export interface ValidateActionOptions {
  /** Teraz (ISO z offsetem). Gdy podane — sprawdzamy, czy daty nie są w przeszłości. */
  now?: string;
  /** Domyślnie "patient" (najbardziej restrykcyjnie). */
  actor?: Actor;
  /** Tolerancja dla dat „w przeszłości” (min), domyślnie 5. */
  graceMin?: number;
}

/**
 * Waliduje akcję zaproponowaną przez LLM: whitelist + schemat zod + reguły względem profilu
 * (istnienie taskId/contactId/placeId, pacjent zmienia tylko zadania z source "patient",
 * dueAt/until nie w przeszłości).
 */
export function validateAction(raw: unknown, profile: Profile, opts: ValidateActionOptions = {}): ActionValidation {
  const parsed = ActionSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`), raw };
  }
  const errors = semanticErrors(parsed.data, profile, opts);
  if (errors.length) return { ok: false, errors, raw };
  return { ok: true, action: parsed.data, requiresConfirmation: requiresConfirmation(parsed.data, profile) };
}

function semanticErrors(action: Action, profile: Profile, opts: ValidateActionOptions): string[] {
  const errors: string[] = [];
  const actor = opts.actor ?? "patient";
  const grace = opts.graceMin ?? 5;
  const hasPlace = (id: string) => profile.places.some((p) => p.id === id);
  const inPast = (iso: string) => opts.now !== undefined && diffMinutes(opts.now, iso) < -grace;

  switch (action.type) {
    case "create_task": {
      const { placeId, dueAt } = action.args;
      if (placeId && !hasPlace(placeId)) errors.push(`args.placeId: nieznane miejsce "${placeId}"`);
      if (inPast(dueAt)) errors.push(`args.dueAt: termin ${dueAt} jest w przeszłości`);
      break;
    }
    case "update_task_status": {
      const task = profile.tasks.find((t) => t.id === action.args.taskId);
      if (!task) errors.push(`args.taskId: nieznane zadanie "${action.args.taskId}"`);
      else {
        if (actor === "patient" && task.source !== "patient")
          errors.push(`args.taskId: zadanie "${task.id}" dodał opiekun — pacjent nie może go zmienić`);
        if (task.status === "done" || task.status === "cancelled")
          errors.push(`args.taskId: zadanie "${task.id}" jest już zamknięte (${task.status})`);
      }
      break;
    }
    case "add_detour": {
      const { placeId, until } = action.args;
      if (placeId && !hasPlace(placeId)) errors.push(`args.placeId: nieznane miejsce "${placeId}"`);
      if (until && inPast(until)) errors.push(`args.until: ${until} jest w przeszłości`);
      break;
    }
    case "call_contact":
      if (!profile.contacts.some((c) => c.id === action.args.contactId))
        errors.push(`args.contactId: nieznany kontakt "${action.args.contactId}"`);
      break;
    default:
      break;
  }
  return errors;
}

// ---------- wykonanie akcji na profilu ----------

/** Akcje, które zmieniają profil (zapis). Pozostałe to efekty po stronie aplikacji (TTS, telefon, monitoring). */
export const PROFILE_WRITE_ACTIONS = ["create_task", "update_task_status"] as const satisfies readonly ActionType[];
export type ProfileWriteAction = ActionOf<(typeof PROFILE_WRITE_ACTIONS)[number]>;

export function isProfileWriteAction(a: Action): a is ProfileWriteAction {
  return (PROFILE_WRITE_ACTIONS as readonly string[]).includes(a.type);
}

export interface ApplyActionOptions {
  /** Teraz (ISO z offsetem) — createdAt, updatedAt, ts zdarzeń. */
  now: string;
  actor: Actor;
  /** Wymuszone id nowego zadania (testy). */
  taskId?: string;
}

export type ApplyActionResult =
  | {
      ok: true;
      /** Nowy profil (immutable). Dla akcji bez zapisu — ten sam obiekt. */
      profile: Profile;
      changed: boolean;
      /** Opis po polsku, np. do dziennika i komunikatu „Zapisano: …”. */
      summary: string;
      /** Id utworzonego zadania (create_task). */
      taskId?: string;
      events: Event[];
    }
  | { ok: false; error: string; events: Event[] };

/**
 * Czysta funkcja: wykonuje (już potwierdzoną) akcję na profilu.
 * Zapisy podbijają version i updatedAt. Akcje bez zapisu zwracają profil bez zmian
 * (ich efekt wykonuje aplikacja). Zawsze zwraca zdarzenia do dziennika.
 */
export function applyAction(profile: Profile, action: Action, opts: ApplyActionOptions): ApplyActionResult {
  const v = validateAction(action, profile, { actor: opts.actor });
  if (!v.ok) {
    const error = v.errors.join("; ");
    return { ok: false, error, events: [createEvent("action_rejected", { action, reason: error, by: opts.actor }, { now: opts.now })] };
  }
  const summary = describeAction(profile, v.action, opts.now);
  if (!isProfileWriteAction(v.action)) {
    return {
      ok: true,
      profile,
      changed: false,
      summary,
      events: [createEvent("action_confirmed", { action: v.action, by: opts.actor }, { now: opts.now })],
    };
  }

  let tasks: Task[];
  let taskId: string | undefined;
  const a = v.action;
  if (a.type === "create_task") {
    const { title, dueAt, placeId, address, why } = a.args;
    taskId = opts.taskId ?? newId("t_");
    const task: Task = {
      id: taskId,
      title,
      dueAt,
      ...(placeId ? { placeId } : {}),
      ...(address ? { address } : {}),
      ...(why ? { why } : {}),
      source: opts.actor,
      status: "planned",
      createdAt: opts.now,
    };
    tasks = [...profile.tasks, task];
  } else {
    taskId = a.args.taskId;
    tasks = profile.tasks.map((t) => (t.id === a.args.taskId ? { ...t, status: a.args.status } : t));
  }
  const next: Profile = { ...profile, tasks, version: profile.version + 1, updatedAt: opts.now };
  return {
    ok: true,
    profile: next,
    changed: true,
    summary,
    taskId,
    events: [createEvent("action_confirmed", { action: a, by: opts.actor, taskId, profileVersion: next.version }, { now: opts.now })],
  };
}

// ---------- opisy po polsku (potwierdzenia, dziennik) ----------

/** „dziś 11:00”, „jutro 10:00”, „w czwartek 7.12 o 9:00”. */
export function describeWhen(dueAt: string, now?: string): string {
  const date = localDate(dueAt);
  const time = localTime(dueAt);
  if (now) {
    const today = localDate(now);
    if (date === today) return `dziś o ${time}`;
    if (date === addDays(today, 1)) return `jutro o ${time}`;
    if (date === addDays(today, 2)) return `pojutrze o ${time}`;
  }
  const [, m, d] = date.split("-").map(Number) as [number, number, number];
  return `${DAY_NAMES_PL[isoDayOfWeek(date)]} ${d}.${String(m).padStart(2, "0")} o ${time}`;
}

/** Krótki opis akcji po polsku, np. „Nowe zadanie: Wizyta u dr Nowak, jutro o 10:00, Przychodnia Zdrowie”. */
export function describeAction(profile: Profile, action: Action, now?: string): string {
  const placeName = (id?: string) => (id ? profile.places.find((p) => p.id === id)?.name : undefined);
  switch (action.type) {
    case "create_task": {
      const { title, dueAt, placeId, address } = action.args;
      const where = placeName(placeId) ?? address;
      return `Nowe zadanie: ${title}, ${describeWhen(dueAt, now)}${where ? `, ${where}` : ""}`;
    }
    case "update_task_status": {
      const t = profile.tasks.find((x) => x.id === action.args.taskId);
      return `Zadanie „${t?.title ?? action.args.taskId}” — ${action.args.status === "done" ? "zrobione" : "odwołane"}`;
    }
    case "add_detour": {
      const where = placeName(action.args.placeId) ?? action.args.address ?? "inne miejsce";
      return `Zmiana planu: najpierw ${where}${action.args.until ? ` (do ${localTime(action.args.until)})` : ""}`;
    }
    case "snooze_monitoring":
      return `Wyciszenie przypomnień na ${action.args.minutes} min`;
    case "escalate":
      return `Eskalacja do poziomu ${action.args.level}: ${action.args.reason}`;
    case "show_ice_card":
      return "Karta ICE";
    case "call_contact": {
      const c = profile.contacts.find((x) => x.id === action.args.contactId);
      return c ? `Telefon do: ${c.name} (${c.relation})` : `Telefon do: ${action.args.contactId}`;
    }
    case "speak":
      return `Komunikat: ${action.args.text}`;
  }
}

/** Pytanie do potwierdzenia, czytane na głos: „Zapisuję: … Zgadza się?”. */
export function confirmationPrompt(profile: Profile, action: Action, now?: string): string {
  if (action.type === "call_contact") {
    const c = profile.contacts.find((x) => x.id === action.args.contactId);
    return `Dzwonię do: ${c ? `${c.name}, ${c.relation}` : action.args.contactId}. Zgadza się?`;
  }
  return `Zapisuję: ${describeAction(profile, action, now)}. Zgadza się?`;
}
