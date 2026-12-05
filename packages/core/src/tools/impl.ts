import type { Place, Profile, Task, AgentContext } from "../schema";
import { navigation, nearestPlace, type LatLng, type Navigation } from "../geo";
import { isoDayOfWeek, localDate, localTime } from "../time";
import { normalizePl, tokenize } from "../text";
import { guidelineSource, rankGuidelines } from "./guidelines";
import type { ToolEnv, ToolResult } from "./types";

// ---------- pomocnicze ----------

export const placeSource = (p: Place) => `profile.places[${p.id}]`;
export const taskSource = (t: Task) => `profile.tasks[${t.id}]`;

export function findHome(profile: Profile): Place | undefined {
  return profile.places.find((p) => p.kind === "home");
}

export function findPlace(profile: Profile, id: string | undefined): Place | undefined {
  return id ? profile.places.find((p) => p.id === id) : undefined;
}

/** Aktywne zadanie: z kontekstu, a jeśli brak — pierwsze ze statusem "active". */
export function resolveActiveTask(profile: Profile, ctx: AgentContext): Task | undefined {
  if (ctx.activeTaskId) {
    const t = profile.tasks.find((x) => x.id === ctx.activeTaskId);
    if (t) return t;
  }
  return profile.tasks.find((t) => t.status === "active");
}

function taskCoords(profile: Profile, t: Task): LatLng | null {
  const pl = findPlace(profile, t.placeId);
  if (pl) return { lat: pl.lat, lng: pl.lng };
  if (t.lat !== undefined && t.lng !== undefined) return { lat: t.lat, lng: t.lng };
  return null;
}

const KIND_WORDS: Record<Place["kind"], string> = {
  home: "dom mieszkanie",
  clinic: "przychodnia lekarz doktor",
  shop: "sklep zakupy",
  friend: "znajomi przyjaciel",
  church: "kosciol msza",
  park: "park spacer",
  other: "",
};

// ---------- narzędzia ----------

export function getIdentity(env: ToolEnv): ToolResult<{
  firstName: string;
  lastName: string;
  preferredAddress: string;
  birthDate: string;
  age: number;
  shortBio: string;
  photoUri?: string;
  homeAddress: string | null;
}> {
  const { identity } = env.profile;
  const home = findHome(env.profile);
  const today = localDate(env.context.now);
  const [by, bm, bd] = identity.birthDate.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  const age = ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  return {
    tool: "get_identity",
    data: {
      firstName: identity.firstName,
      lastName: identity.lastName,
      preferredAddress: identity.preferredAddress,
      birthDate: identity.birthDate,
      age,
      shortBio: identity.shortBio,
      ...(identity.photoUri ? { photoUri: identity.photoUri } : {}),
      homeAddress: home?.address ?? null,
    },
    source: ["profile.identity", ...(home ? [placeSource(home)] : [])],
  };
}

export function getContacts(env: ToolEnv): ToolResult<{ contacts: Profile["contacts"] }> {
  return {
    tool: "get_contacts",
    data: { contacts: env.profile.contacts },
    source: env.profile.contacts.map((c) => `profile.contacts[${c.id}]`),
  };
}

export interface PlanItem {
  kind: "task" | "routine";
  id: string;
  title: string;
  /** "HH:MM" */
  time: string;
  dueAt?: string;
  durationMin?: number;
  status?: Task["status"];
  why?: string;
  placeId?: string;
  placeName?: string;
  address?: string;
  source: string;
}

export function getTodayPlan(env: ToolEnv, args: { date?: string } = {}): ToolResult<{ date: string; items: PlanItem[] }> {
  const { profile } = env;
  const date = args.date ?? localDate(env.context.now);
  const dow = isoDayOfWeek(date);
  const items: PlanItem[] = [];

  for (const t of profile.tasks) {
    if (localDate(t.dueAt) !== date || t.status === "cancelled") continue;
    const pl = findPlace(profile, t.placeId);
    items.push({
      kind: "task",
      id: t.id,
      title: t.title,
      time: localTime(t.dueAt),
      dueAt: t.dueAt,
      status: t.status,
      ...(t.durationMin ? { durationMin: t.durationMin } : {}),
      ...(t.why ? { why: t.why } : {}),
      ...(pl ? { placeId: pl.id, placeName: pl.name, address: pl.address } : t.address ? { address: t.address } : {}),
      source: taskSource(t),
    });
  }
  for (const r of profile.routines) {
    if (!r.daysOfWeek.includes(dow)) continue;
    const pl = findPlace(profile, r.placeId);
    items.push({
      kind: "routine",
      id: r.id,
      title: r.title,
      time: r.time,
      ...(r.durationMin ? { durationMin: r.durationMin } : {}),
      ...(pl ? { placeId: pl.id, placeName: pl.name, address: pl.address } : {}),
      source: `profile.routines[${r.id}]`,
    });
  }
  // przy tej samej godzinie zadania przed nawykami
  items.sort((a, b) => a.time.localeCompare(b.time) || (a.kind === b.kind ? 0 : a.kind === "task" ? -1 : 1));
  return { tool: "get_today_plan", data: { date, items }, source: items.map((i) => i.source) };
}

export interface CurrentContextData {
  now: string;
  date: string;
  time: string;
  location: { lat: number; lng: number; accuracyM?: number; ts: string } | null;
  nearestPlace: { id: string; name: string; description: string; distanceM: number; inside: boolean } | null;
  activeTask: { id: string; title: string; dueAt: string; why?: string; placeName?: string } | null;
  target: ({ kind: "task" | "detour"; label: string; placeId?: string; address?: string } & { nav: Navigation | null }) | null;
  home: { placeId: string; address: string; nav: Navigation | null } | null;
  network: "online" | "offline" | "unknown";
}

export function getCurrentContext(env: ToolEnv): ToolResult<CurrentContextData> {
  const { profile, context: ctx } = env;
  const source: string[] = ["context.now"];
  const loc = ctx.location ?? null;
  if (loc) source.push("context.location");

  let nearest: CurrentContextData["nearestPlace"] = null;
  if (loc) {
    const n = nearestPlace(profile.places, loc);
    if (n) {
      nearest = {
        id: n.place.id,
        name: n.place.name,
        description: n.place.description,
        distanceM: Math.round(n.distanceM),
        inside: n.inside,
      };
      source.push(placeSource(n.place));
    }
  }

  const task = resolveActiveTask(profile, ctx);
  let activeTask: CurrentContextData["activeTask"] = null;
  if (task) {
    const pl = findPlace(profile, task.placeId);
    activeTask = {
      id: task.id,
      title: task.title,
      dueAt: task.dueAt,
      ...(task.why ? { why: task.why } : {}),
      ...(pl ? { placeName: pl.name } : {}),
    };
    source.push(taskSource(task));
  }

  let target: CurrentContextData["target"] = null;
  if (ctx.detour) {
    const d = ctx.detour;
    const pl = findPlace(profile, d.placeId);
    const coords: LatLng | null = pl ? pl : d.lat !== undefined && d.lng !== undefined ? { lat: d.lat, lng: d.lng } : null;
    target = {
      kind: "detour",
      label: pl?.name ?? d.label ?? d.address ?? "objazd",
      ...(pl ? { placeId: pl.id, address: pl.address } : d.address ? { address: d.address } : {}),
      nav: loc && coords ? navigation(loc, coords) : null,
    };
    source.push("context.detour");
    if (pl) source.push(placeSource(pl));
  } else if (task) {
    const pl = findPlace(profile, task.placeId);
    const coords = taskCoords(profile, task);
    target = {
      kind: "task",
      label: pl?.name ?? task.address ?? task.title,
      ...(pl ? { placeId: pl.id, address: pl.address } : task.address ? { address: task.address } : {}),
      nav: loc && coords ? navigation(loc, coords) : null,
    };
    if (pl) source.push(placeSource(pl));
  }

  const homePl = findHome(profile);
  const home: CurrentContextData["home"] = homePl
    ? { placeId: homePl.id, address: homePl.address, nav: loc ? navigation(loc, homePl) : null }
    : null;
  if (homePl) source.push(placeSource(homePl));

  return {
    tool: "get_current_context",
    data: {
      now: ctx.now,
      date: localDate(ctx.now),
      time: localTime(ctx.now),
      location: loc,
      nearestPlace: nearest,
      activeTask,
      target,
      home,
      network: ctx.network ?? "unknown",
    },
    source: [...new Set(source)],
  };
}

export function getPlace(env: ToolEnv, args: { id?: string; query?: string }): ToolResult<{ place: Place | null; alternatives: Place[] }> {
  const { places } = env.profile;
  if (args.id) {
    const p = places.find((x) => x.id === args.id) ?? null;
    return { tool: "get_place", data: { place: p, alternatives: [] }, source: p ? [placeSource(p)] : ["profile.places"] };
  }
  const q = tokenize(args.query ?? "");
  const scored = places
    .map((p) => {
      const hay = tokenize(`${p.name} ${p.address} ${p.description} ${KIND_WORDS[p.kind]}`);
      const name = normalizePl(p.name);
      let score = 0;
      for (const t of q) {
        if (name.includes(t)) score += 3;
        for (const h of hay) if (h.startsWith(t) || t.startsWith(h)) score += 1;
      }
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const best = scored[0]?.p ?? null;
  return {
    tool: "get_place",
    data: { place: best, alternatives: scored.slice(1, 3).map((x) => x.p) },
    source: best ? [placeSource(best)] : ["profile.places"],
  };
}

export function getRouteHome(env: ToolEnv): ToolResult<{
  homeName: string | null;
  address: string | null;
  description: string | null;
  nav: Navigation | null;
  inside: boolean;
}> {
  const home = findHome(env.profile);
  const loc = env.context.location ?? null;
  if (!home) {
    return { tool: "get_route_home", data: { homeName: null, address: null, description: null, nav: null, inside: false }, source: ["profile.places"] };
  }
  const nav = loc ? navigation(loc, home) : null;
  return {
    tool: "get_route_home",
    data: {
      homeName: home.name,
      address: home.address,
      description: home.description,
      nav,
      inside: nav ? nav.distanceM <= home.radiusM : false,
    },
    source: [placeSource(home), ...(loc ? ["context.location"] : [])],
  };
}

export function searchGuidelines(
  env: ToolEnv,
  args: { query: string; limit?: number },
): ToolResult<{ fragments: { file: string; section: string; text: string; source: string }[] }> {
  const hits = rankGuidelines(env.guidelines ?? [], args.query, args.limit ?? 3);
  const fragments = hits.map((c) => ({ ...c, source: guidelineSource(c) }));
  return { tool: "search_guidelines", data: { fragments }, source: fragments.map((f) => f.source) };
}
