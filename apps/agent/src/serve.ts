/**
 * Sync server na LAN (SPEC §9): telefon pacjenta ↔ komputer opiekuna. node:http, bez frameworków.
 *
 *   GET  /health            bez tokenu
 *   GET  /pairing           URL + token + treść QR (tylko z localhost albo z tokenem)
 *   GET  /profile           profil (źródło prawdy u opiekuna)
 *   PUT  /profile           pełny profil od opiekuna (panel) → version+1
 *   GET  /events?since=ISO&type=… dziennik zdarzeń
 *   POST /events            {events: Event[]} z telefonu, dopisywane po id
 *   POST /tasks             {tasks: Task[]} zadania pacjenta, merge po id (mergePatientTasks)
 *
 * Autoryzacja: nagłówek `Authorization: Bearer <token>`. Token z KOTWICA_TOKEN albo losowy, zapisany w data/state/.
 * Stan: data/state/<profil>.json + data/state/<profil>.events.jsonl (poza gitem).
 */
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { basename, join } from "node:path";
import {
  APP_NAME,
  PushEventsBodySchema,
  PushTasksBodySchema,
  PutProfileBodySchema,
  SYNC_API_VERSION,
  createEvent,
  mergeEvents,
  mergePatientTasks,
  pairingPayload,
  toLocalIso,
  type Event,
} from "@kotwica/core";
import { ProfileStore } from "./store";

const log = (...a: unknown[]) => console.error(`[${APP_NAME} sync]`, ...a);

export interface SyncServerOptions {
  /** Profil startowy (kopiowany do stanu przy pierwszym uruchomieniu). */
  seedProfilePath: string;
  stateDir: string;
  port?: number;
  host?: string;
  token?: string;
  now?: () => string;
}

export function lanAddress(): string {
  for (const list of Object.values(networkInterfaces())) {
    for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) return i.address;
  }
  return "127.0.0.1";
}

async function exists(p: string): Promise<boolean> {
  return readFile(p).then(
    () => true,
    () => false,
  );
}

export async function prepareState(opts: SyncServerOptions): Promise<{ store: ProfileStore; token: string }> {
  await mkdir(opts.stateDir, { recursive: true });
  const name = basename(opts.seedProfilePath).replace(/\.json$/i, "");
  const profilePath = join(opts.stateDir, `${name}.json`);
  if (!(await exists(profilePath))) {
    await copyFile(opts.seedProfilePath, profilePath);
    log(`stan zainicjowany z ${opts.seedProfilePath}`);
  }
  const tokenPath = join(opts.stateDir, "token.txt");
  let token = opts.token;
  if (!token) {
    token = (await readFile(tokenPath, "utf8").catch(() => "")).trim();
    if (!token) {
      token = randomBytes(12).toString("base64url");
      await writeFile(tokenPath, `${token}\n`, { mode: 0o600 });
    }
  }
  return { store: new ProfileStore(profilePath, join(opts.stateDir, `${name}.events.jsonl`)), token };
}

const MAX_BODY = 2 * 1024 * 1024;

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, "Za duże zapytanie"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new HttpError(400, "Niepoprawny JSON"));
      }
    });
    req.on("error", reject);
  });
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function isLocal(req: IncomingMessage): boolean {
  const a = req.socket.remoteAddress ?? "";
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}

export async function startSyncServer(opts: SyncServerOptions) {
  const { store, token } = await prepareState(opts);
  const port = opts.port ?? 8787;
  const host = opts.host ?? "0.0.0.0";
  const now = opts.now ?? (() => toLocalIso(new Date()));
  const url = `http://${lanAddress()}:${port}`;
  await store.load(); // walidacja stanu na starcie

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "authorization, content-type");
    res.setHeader("access-control-allow-methods", "GET, PUT, POST, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const u = new URL(req.url ?? "/", "http://localhost");
    const route = `${req.method} ${u.pathname.replace(/\/+$/, "") || "/"}`;
    try {
      if (route === "GET /health") return send(res, 200, { ok: true, app: "kotwica", apiVersion: SYNC_API_VERSION });
      const authed = req.headers.authorization === `Bearer ${token}`;
      if (route === "GET /pairing") {
        if (!authed && !isLocal(req)) throw new HttpError(401, "Brak autoryzacji");
        return send(res, 200, { url, token, qr: pairingPayload(url, token), apiVersion: SYNC_API_VERSION });
      }
      if (!authed) throw new HttpError(401, "Brak autoryzacji");

      switch (route) {
        case "GET /profile":
          return send(res, 200, await store.load());
        case "PUT /profile": {
          const parsed = PutProfileBodySchema.safeParse(await readBody(req));
          if (!parsed.success) throw new HttpError(400, "Niepoprawny profil", parsed.error.issues);
          const current = await store.load();
          const next = { ...parsed.data, version: Math.max(parsed.data.version, current.version) + 1, updatedAt: now() };
          await store.save(next);
          await store.appendEvents([createEvent("sync", { direction: "pull", ok: true, what: "profile", by: "caregiver", version: next.version }, { now: now() })]);
          log(`PUT /profile → v${next.version}`);
          return send(res, 200, next);
        }
        case "GET /events": {
          const since = u.searchParams.get("since");
          const types = u.searchParams.getAll("type");
          let events: Event[] = await store.readEvents();
          if (since) events = events.filter((e) => Date.parse(e.ts) > Date.parse(since));
          if (types.length) events = events.filter((e) => types.includes(e.type));
          return send(res, 200, { events });
        }
        case "POST /events": {
          const parsed = PushEventsBodySchema.safeParse(await readBody(req));
          if (!parsed.success) throw new HttpError(400, "Niepoprawne zdarzenia", parsed.error.issues);
          const { added } = mergeEvents(await store.readEvents(), parsed.data.events);
          await store.appendEvents(added);
          log(`POST /events +${added.length}`);
          return send(res, 200, { added: added.length });
        }
        case "POST /tasks": {
          const parsed = PushTasksBodySchema.safeParse(await readBody(req));
          if (!parsed.success) throw new HttpError(400, "Niepoprawne zadania", parsed.error.issues);
          const r = mergePatientTasks(await store.load(), parsed.data.tasks, now());
          if (r.profile.version !== (await store.load()).version) await store.save(r.profile);
          await store.appendEvents([
            createEvent("sync", { direction: "push", ok: true, what: "tasks", added: r.added, updated: r.updated, rejected: r.rejected }, { now: now() }),
          ]);
          log(`POST /tasks +${r.added.length} ~${r.updated.length} ✗${r.rejected.length}`);
          return send(res, 200, { added: r.added, updated: r.updated, rejected: r.rejected, profileVersion: r.profile.version });
        }
        default:
          throw new HttpError(404, "Nie ma takiego endpointu");
      }
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) log("błąd:", e);
      send(res, status, { error: (e as Error).message, ...(e instanceof HttpError && e.details ? { details: e.details } : {}) });
    }
  });

  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  log(`nasłuch ${host}:${port} — telefon: ${url}, token: ${token}`);
  log(`stan: ${store.profilePath}`);
  return { server, url, token, store };
}
