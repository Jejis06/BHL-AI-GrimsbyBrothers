import { z } from "zod";
import { IdSchema, IsoDateTimeSchema, type Profile } from "../schema";
import { EscalationLevelSchema } from "../escalation";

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

/**
 * Waliduje akcję zaproponowaną przez LLM (whitelist + schemat).
 * TODO(B2): walidacja semantyczna względem profilu — istnienie taskId/contactId/placeId,
 * pacjent zmienia tylko zadania z source "patient", dueAt nie w przeszłości itp.
 */
export function validateAction(raw: unknown, profile: Profile): ActionValidation {
  const parsed = ActionSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`), raw };
  }
  return { ok: true, action: parsed.data, requiresConfirmation: requiresConfirmation(parsed.data, profile) };
}
