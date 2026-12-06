/** Klient sync servera (apps/agent --serve). Panel działa na tym samym Macu, więc token pobiera z /pairing. */
import type { Event, LearnedPlace, LikelyLocation, LocationSample, PoliceReport, Profile, SearchPlan } from "@kotwica/core";

export const DEFAULT_SERVER = (import.meta.env.VITE_KOTWICA_SERVER as string | undefined) ?? "http://127.0.0.1:8787";

export interface Pairing {
  url: string;
  token: string;
  qr: string;
}

export class SyncApi {
  constructor(
    readonly base: string,
    private token = "",
  ) {}

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(this.token ? { authorization: `Bearer ${this.token}` } : {}), ...init.headers },
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; details?: unknown };
    if (!res.ok) throw new Error(`${res.status}: ${body.error ?? "błąd serwera"}${body.details ? ` — ${JSON.stringify(body.details).slice(0, 300)}` : ""}`);
    return body as T;
  }

  async pairing(): Promise<Pairing> {
    const p = await this.req<Pairing>("/pairing");
    this.token = p.token;
    return p;
  }
  profile = () => this.req<Profile>("/profile");
  saveProfile = (p: Profile) => this.req<Profile>("/profile", { method: "PUT", body: JSON.stringify(p) });
  events = () => this.req<{ events: Event[] }>("/events").then((r) => r.events);
  analytics = () => this.req<Analytics>("/analytics");
  search = () => this.req<SearchResult>("/search");
  chat = (text: string, sessionId = "panel") => this.req<ChatReply>("/chat", { method: "POST", body: JSON.stringify({ text, sessionId }) });
}

export interface DayRow {
  date: string;
  minutesAway: number;
  alarms: number;
  escalations: number;
  maxLevel: number;
}

export interface PlanItem {
  kind: "task" | "routine";
  id: string;
  title: string;
  time: string;
  placeName?: string;
  why?: string;
  status?: string;
  source: string;
}

export interface Analytics {
  now: string;
  learned: (LearnedPlace & { name?: string })[];
  days: DayRow[];
  yesterday: { date: string; samples: LocationSample[] };
  lastSample: LocationSample | null;
  tomorrow: { date: string; items: PlanItem[] };
  alarms: Event[];
}

export interface SearchResult {
  now: string;
  lastKnown: LocationSample | null;
  ranked: LikelyLocation[];
  plan: SearchPlan;
  report: PoliceReport;
  reportText: string;
}

export interface ChatReply {
  say: string;
  citations: string[];
  actions: unknown[];
  tools: string[];
  strategy?: string;
  latencyMs: number;
}
