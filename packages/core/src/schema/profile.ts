import { z } from "zod";
import {
  HHMMSchema,
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LatSchema,
  LngSchema,
} from "./common";

/** Progi wyzwalaczy (SPEC §3, §6). Przechowywane w `preferences.thresholds`. */
export const ThresholdsSchema = z.object({
  unknownPlaceMin: z.number().int().positive().default(15),
  movingAwayMin: z.number().int().positive().default(10),
  lateMin: z.number().int().positive().default(30),
  snoozeMin: z.number().int().positive().default(30),
});
export type Thresholds = z.infer<typeof ThresholdsSchema>;

export const IdentitySchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  /** Forma zwracania się, np. "Panie Janie". */
  preferredAddress: z.string().min(1),
  birthDate: IsoDateSchema,
  photoUri: z.string().optional(),
  /** Bio "dla siebie", 2–4 zdania. */
  shortBio: z.string(),
});
export type Identity = z.infer<typeof IdentitySchema>;

/** Kolejność w `profile.contacts` = kolejność dzwonienia. */
export const ContactSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  /** np. "córka" */
  relation: z.string().min(1),
  phone: z.string().min(3),
  photoUri: z.string().optional(),
  notes: z.string().optional(),
  /** Zgoda opiekuna na wysyłanie temu kontaktowi położenia pacjenta w SMS-ie (Łącznik). */
  shareLocation: z.boolean().optional(),
});
export type Contact = z.infer<typeof ContactSchema>;

export const PlaceKindSchema = z.enum(["home", "clinic", "shop", "friend", "church", "park", "other"]);
export type PlaceKind = z.infer<typeof PlaceKindSchema>;

export const PlaceSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  kind: PlaceKindSchema,
  address: z.string(),
  lat: LatSchema,
  lng: LngSchema,
  radiusM: z.number().positive(),
  /** Opis rozpoznawczy, np. "zielony szyld". */
  description: z.string(),
  /** Skąd miejsce: wpisane przez opiekuna albo wykryte z historii lokalizacji (places/learnPlaces). */
  source: z.enum(["caregiver", "learned"]).optional(),
  /** Nawigator prowadzi tylko do miejsc zatwierdzonych (brak pola = zatwierdzone, np. wpisane przez opiekuna). */
  confirmed: z.boolean().optional(),
});
export type Place = z.infer<typeof PlaceSchema>;

export const RoutineSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  placeId: IdSchema.optional(),
  /** Dni tygodnia ISO: 1 = poniedziałek … 7 = niedziela. */
  daysOfWeek: z.array(z.number().int().min(1).max(7)).min(1),
  time: HHMMSchema,
  durationMin: z.number().int().positive().optional(),
  notes: z.string().optional(),
});
export type Routine = z.infer<typeof RoutineSchema>;

export const TaskSourceSchema = z.enum(["caregiver", "patient"]);
export type TaskSource = z.infer<typeof TaskSourceSchema>;
export const TaskStatusSchema = z.enum(["planned", "active", "done", "cancelled"]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  placeId: IdSchema.optional(),
  address: z.string().optional(),
  lat: LatSchema.optional(),
  lng: LngSchema.optional(),
  dueAt: IsoDateTimeSchema,
  durationMin: z.number().int().positive().optional(),
  source: TaskSourceSchema,
  status: TaskStatusSchema,
  /** Po co, np. "kontrola ciśnienia u dr Nowak". */
  why: z.string().optional(),
  createdAt: IsoDateTimeSchema,
});
export type Task = z.infer<typeof TaskSchema>;

export const MedicationSchema = z.object({
  name: z.string().min(1),
  dose: z.string(),
  schedule: z.string(),
});
export type Medication = z.infer<typeof MedicationSchema>;

/** Tylko do karty ICE. */
export const MedicalSchema = z.object({
  medications: z.array(MedicationSchema).default([]),
  allergies: z.array(z.string()).default([]),
  conditions: z.array(z.string()).default([]),
  bloodType: z.string().optional(),
});
export type Medical = z.infer<typeof MedicalSchema>;

export const ToneSchema = z.enum(["ciepły", "rzeczowy"]);
export type Tone = z.infer<typeof ToneSchema>;

export const PreferencesSchema = z.object({
  tone: ToneSchema.default("ciepły"),
  fontScale: z.number().min(0.8).max(3).default(1.2),
  morningCheckInTime: HHMMSchema.default("08:30"),
  nightStart: HHMMSchema.default("22:00"),
  nightEnd: HHMMSchema.default("06:00"),
  thresholds: ThresholdsSchema,
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export const ProfileSchema = z
  .object({
    /** Inkrementowany przy każdej zmianie (sync). */
    version: z.number().int().nonnegative(),
    updatedAt: IsoDateTimeSchema,
    identity: IdentitySchema,
    contacts: z.array(ContactSchema),
    places: z.array(PlaceSchema),
    routines: z.array(RoutineSchema),
    tasks: z.array(TaskSchema),
    medical: MedicalSchema,
    preferences: PreferencesSchema,
  })
  .superRefine((p, ctx) => {
    const placeIds = new Set(p.places.map((pl) => pl.id));
    if (!p.places.some((pl) => pl.kind === "home")) {
      ctx.addIssue({ code: "custom", path: ["places"], message: "Profil musi mieć miejsce typu home" });
    }
    const checkUnique = (key: "contacts" | "places" | "routines" | "tasks") => {
      const seen = new Set<string>();
      p[key].forEach((item, i) => {
        if (seen.has(item.id)) ctx.addIssue({ code: "custom", path: [key, i, "id"], message: `Powtórzone id: ${item.id}` });
        seen.add(item.id);
      });
    };
    checkUnique("contacts");
    checkUnique("places");
    checkUnique("routines");
    checkUnique("tasks");
    p.routines.forEach((r, i) => {
      if (r.placeId && !placeIds.has(r.placeId))
        ctx.addIssue({ code: "custom", path: ["routines", i, "placeId"], message: `Nieznane miejsce: ${r.placeId}` });
    });
    p.tasks.forEach((t, i) => {
      if (t.placeId && !placeIds.has(t.placeId))
        ctx.addIssue({ code: "custom", path: ["tasks", i, "placeId"], message: `Nieznane miejsce: ${t.placeId}` });
    });
  });

/** Profil po walidacji (wartości domyślne uzupełnione). */
export type Profile = z.infer<typeof ProfileSchema>;
/** Profil przed walidacją (np. surowy JSON z panelu). */
export type ProfileInput = z.input<typeof ProfileSchema>;

export function parseProfile(data: unknown): Profile {
  return ProfileSchema.parse(data);
}

export function safeParseProfile(data: unknown) {
  return ProfileSchema.safeParse(data);
}
