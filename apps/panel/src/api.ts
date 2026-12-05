/** Klient sync servera (apps/agent --serve). Panel działa na tym samym Macu, więc token pobiera z /pairing. */
import type { Event, Profile } from "@kotwica/core";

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
}
