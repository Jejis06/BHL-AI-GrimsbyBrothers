import { z } from "zod";
import { IsoDateSchema } from "../schema";
import { toJsonSchema } from "../jsonSchema";
import type { LLMToolSpec } from "../llm/types";
import {
  getContacts,
  getCurrentContext,
  getIdentity,
  getPlace,
  getRouteHome,
  getTodayPlan,
  searchGuidelines,
} from "./impl";
import { ToolError, type ToolDefinition, type ToolEnv, type ToolName, type ToolResult } from "./types";

export const ToolArgsSchemas = {
  get_identity: z.object({}),
  get_contacts: z.object({}),
  get_today_plan: z.object({ date: IsoDateSchema.optional().describe("Data YYYY-MM-DD; domyślnie dziś") }),
  get_current_context: z.object({}),
  get_place: z
    .object({
      id: z.string().optional().describe("Id miejsca z profilu"),
      query: z.string().optional().describe("Szukana fraza, np. 'apteka', 'lekarz'"),
    })
    .refine((a) => a.id || a.query, { message: "Podaj id albo query" }),
  get_route_home: z.object({}),
  search_guidelines: z.object({
    query: z.string().min(1).describe("Czego szukać w wytycznych komunikacji"),
    limit: z.number().int().min(1).max(5).optional(),
  }),
} satisfies Record<ToolName, z.ZodType>;

const DESCRIPTIONS: Record<ToolName, string> = {
  get_identity: "Zwraca tożsamość pacjenta: imię, nazwisko, formę zwracania się, wiek, krótkie bio i adres domu.",
  get_contacts: "Zwraca listę bliskich w kolejności dzwonienia (imię, relacja, telefon).",
  get_today_plan: "Zwraca zadania i stałe nawyki na dany dzień (domyślnie dziś), posortowane po godzinie.",
  get_current_context:
    "Zwraca bieżącą sytuację: czas, lokalizację, najbliższe znane miejsce, aktywne zadanie, odległość i kierunek do celu oraz do domu.",
  get_place: "Zwraca znane miejsce z profilu po id lub frazie, z adresem i opisem rozpoznawczym.",
  get_route_home: "Zwraca drogę do domu: odległość, kierunek (np. północny wschód), adres i opis domu.",
  search_guidelines: "Wyszukuje fragmenty wytycznych komunikacji z osobą z demencją.",
};

const IMPLS: Record<ToolName, (env: ToolEnv, args: never) => ToolResult> = {
  get_identity: getIdentity,
  get_contacts: getContacts,
  get_today_plan: getTodayPlan,
  get_current_context: getCurrentContext,
  get_place: getPlace,
  get_route_home: getRouteHome,
  search_guidelines: searchGuidelines,
};

export const TOOL_DEFINITIONS: ToolDefinition[] = (Object.keys(ToolArgsSchemas) as ToolName[]).map((name) => ({
  name,
  description: DESCRIPTIONS[name],
  argsSchema: ToolArgsSchemas[name],
  parameters: toJsonSchema(ToolArgsSchemas[name], "input"),
}));

/** Narzędzia w formacie dla LLMProvider.chat({ tools }). */
export function toolSpecsForLLM(): LLMToolSpec[] {
  return TOOL_DEFINITIONS.map(({ name, description, parameters }) => ({ name, description, parameters }));
}

export function isToolName(name: string): name is ToolName {
  return Object.prototype.hasOwnProperty.call(ToolArgsSchemas, name);
}

/** Waliduje argumenty i wykonuje narzędzie. Rzuca ToolError dla nieznanej nazwy lub złych argumentów. */
export function executeTool(name: string, rawArgs: unknown, env: ToolEnv): ToolResult {
  if (!isToolName(name)) throw new ToolError(name, "nieznane narzędzie");
  const parsed = ToolArgsSchemas[name].safeParse(rawArgs ?? {});
  if (!parsed.success) throw new ToolError(name, parsed.error.issues.map((i) => i.message).join("; "));
  return IMPLS[name](env, parsed.data as never);
}
