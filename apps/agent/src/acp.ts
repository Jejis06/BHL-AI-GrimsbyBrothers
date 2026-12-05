/**
 * Agent ACP (Agent Client Protocol) po stdio — dla JetBrains Air / AI Assistant.
 * SDK: @agentclientprotocol/sdk (dawniej @zed-industries/agent-client-protocol).
 *
 * Obsługiwane: initialize, session/new, session/prompt (odpowiedź strumieniowana przez
 * session/update: tool_call / tool_call_update / agent_message_chunk), session/cancel.
 * Zapisy (create_task, update_task_status) → session/request_permission → zapis pliku profilu
 * + zdarzenia action_confirmed / action_rejected w dzienniku.
 *
 * UWAGA: stdout = kanał protokołu (NDJSON). Wszystkie logi wyłącznie na stderr.
 */
import { randomUUID } from "node:crypto";
import { Readable, Writable } from "node:stream";
import {
  PROTOCOL_VERSION,
  agent,
  ndJsonStream,
  type AgentContext as AcpClient,
  type ContentBlock,
  type SessionUpdate,
  type StopReason,
} from "@agentclientprotocol/sdk";
import {
  APP_NAME,
  applyAction,
  createEvent,
  describeAction,
  isProfileWriteAction,
  runAgentTurn,
  toLocalIso,
  validateAction,
  type Action,
  type AgentContext,
  type ChatMessage,
  type ChatRequest,
  type ChatResponse,
  type Event,
  type LLMProvider,
} from "@kotwica/core";
import { operatorPrompt } from "./prompt";
import type { ProfileStore } from "./store";

/** Provider, który opcjonalnie przyjmuje sygnał przerwania (OllamaProvider z core). */
export type AbortableProvider = LLMProvider & {
  chat(req: ChatRequest, opts?: { signal?: AbortSignal }): Promise<ChatResponse>;
};

/** Wiąże sygnał session/cancel z każdym wywołaniem modelu. */
function withSignal(p: AbortableProvider, signal: AbortSignal): LLMProvider {
  return { id: p.id, ready: () => p.ready(), chat: (req) => p.chat(req, { signal }) };
}

export const log = (...args: unknown[]) => console.error(`[${APP_NAME} acp]`, ...args);

interface Session {
  id: string;
  history: ChatMessage[];
  abort: AbortController | null;
  /** Zadanie czekające na godzinę (z poprzedniej tury). */
  pendingAction?: unknown;
}

export interface AcpAgentOptions {
  provider: AbortableProvider;
  store: ProfileStore;
  /** Nadpisanie „teraz” (KOTWICA_NOW) — do testów i demo. */
  now?: () => string;
  version?: string;
}

const NON_DESKTOP_ACTIONS: Partial<Record<Action["type"], string>> = {
  call_contact: "dzwonienie",
  escalate: "eskalacja",
  show_ice_card: "karta ICE",
  speak: "odczyt na głos",
  snooze_monitoring: "wyciszenie monitoringu",
  add_detour: "objazd",
};

export function createAcpAgent(opts: AcpAgentOptions) {
  const sessions = new Map<string, Session>();
  const now = opts.now ?? (() => toLocalIso(new Date()));

  const update = (client: AcpClient, sessionId: string, u: SessionUpdate) =>
    client.notify("session/update", { sessionId, update: u });

  /** „Strumieniowanie” gotowej odpowiedzi kawałkami (model zwraca JSON, więc tniemy pole say). */
  async function streamText(client: AcpClient, sessionId: string, text: string, signal: AbortSignal) {
    const parts = text.match(/\s*\S+\s*/g) ?? [text];
    for (let i = 0; i < parts.length; i += 3) {
      if (signal.aborted) return;
      await update(client, sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: parts.slice(i, i + 3).join("") },
      });
    }
  }

  async function handleWrite(client: AcpClient, session: Session, action: Action, events: Event[], signal: AbortSignal) {
    if (!isProfileWriteAction(action)) return;
    const sid = session.id;
    const profile = await opts.store.load(); // świeży stan pliku
    const nowIso = now();
    const check = validateAction(action, profile, { actor: "caregiver", now: nowIso });
    const toolCallId = `write_${randomUUID()}`;
    const title = describeAction(profile, action, nowIso);
    if (!check.ok) {
      const problem = check.errors.join("; ");
      events.push(createEvent("action_rejected", { action, reason: problem, channel: "acp" }));
      await streamText(client, sid, `\n\nNie mogę zapisać: ${problem}.`, signal);
      return;
    }

    await update(client, sid, {
      sessionUpdate: "tool_call",
      toolCallId,
      title,
      kind: "edit",
      status: "pending",
      rawInput: action,
      locations: [{ path: opts.store.profilePath }],
    });

    let outcome: "allow" | "reject" | "cancelled" = "cancelled";
    try {
      const res = await client.request(
        "session/request_permission",
        {
          sessionId: sid,
          toolCall: { toolCallId, title, kind: "edit", status: "pending", rawInput: action },
          options: [
            { optionId: "allow", name: "Zapisz", kind: "allow_once" },
            { optionId: "reject", name: "Odrzuć", kind: "reject_once" },
          ],
        },
        { cancellationSignal: signal },
      );
      if (res.outcome.outcome === "selected") outcome = res.outcome.optionId === "allow" ? "allow" : "reject";
    } catch (e) {
      log("request_permission nie powiodło się:", (e as Error).message);
    }

    if (outcome !== "allow") {
      events.push(createEvent("action_rejected", { action, reason: outcome === "reject" ? "operator_rejected" : "cancelled", channel: "acp" }));
      await update(client, sid, { sessionUpdate: "tool_call_update", toolCallId, status: "failed" });
      await streamText(client, sid, "\n\nNie zapisano.", signal);
      return;
    }

    const applied = applyAction(profile, action, { now: now(), actor: "caregiver" });
    events.push(...applied.events.map((e) => ({ ...e, payload: { ...e.payload, channel: "acp" } })));
    if (!applied.ok) {
      await update(client, sid, { sessionUpdate: "tool_call_update", toolCallId, status: "failed" });
      await streamText(client, sid, `\n\nNie zapisano: ${applied.error}.`, signal);
      return;
    }
    await opts.store.save(applied.profile);
    log(`zapisano: ${applied.summary} (profil v${applied.profile.version})`);
    await update(client, sid, {
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: `Zapisano w profilu (wersja ${applied.profile.version}).` } }],
    });
    await streamText(client, sid, `\n\nZapisano: ${applied.summary}.`, signal);
  }

  const app = agent({ name: `${APP_NAME} agent` })
    .onRequest("initialize", ({ params }) => {
      log(`initialize od ${params.clientInfo?.name ?? "?"} (protokół ${params.protocolVersion})`);
      return {
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: {
          loadSession: false,
          promptCapabilities: { image: false, audio: false, embeddedContext: true },
        },
        agentInfo: { name: "kotwica-agent", title: `${APP_NAME} — asystent opiekuna`, version: opts.version ?? "0.1.0" },
        authMethods: [],
      };
    })
    .onRequest("session/new", ({ params }) => {
      const id = `kotwica_${randomUUID()}`;
      sessions.set(id, { id, history: [], abort: null });
      log(`session/new ${id} cwd=${params.cwd}`);
      return { sessionId: id };
    })
    .onNotification("session/cancel", ({ params }) => {
      const s = sessions.get(params.sessionId);
      log(`session/cancel ${params.sessionId}`);
      s?.abort?.abort();
    })
    .onRequest("session/prompt", async ({ params, client, signal: reqSignal }) => {
      const session = sessions.get(params.sessionId);
      if (!session) throw new Error(`Nieznana sesja: ${params.sessionId}`);
      session.abort?.abort();
      const ac = new AbortController();
      session.abort = ac;
      const onReqAbort = () => ac.abort();
      reqSignal.addEventListener("abort", onReqAbort);
      const signal = ac.signal;
      const sid = session.id;
      const events: Event[] = [];
      let stopReason: StopReason = "end_turn";

      try {
        const userText = promptText(params.prompt);
        log(`prompt: ${userText.slice(0, 120)}`);
        const [profile, eventLog] = await Promise.all([opts.store.load(), opts.store.readEvents()]);
        const context: AgentContext = { now: now(), location: null, network: "online" };

        const turn = await runAgentTurn(withSignal(opts.provider, signal), profile, context, session.history, userText, {
          mode: "chat",
          actor: "caregiver",
          channel: "acp",
          toolStrategy: "auto",
          systemExtra: operatorPrompt(profile, context),
          eventLog,
          prefetchDays: 7,
          ...(session.pendingAction ? { pendingAction: session.pendingAction } : {}),
          // na desktopie sensowne są tylko zapisy w profilu; reszta (telefon, TTS, karta ICE) działa w aplikacji
          allowedActions: ["create_task", "update_task_status"],
          onTool: (t) => {
            const toolCallId = `tool_${t.id}`;
            void (t.phase === "start"
              ? update(client, sid, { sessionUpdate: "tool_call", toolCallId, title: `Narzędzie: ${t.name}`, kind: "read", status: "in_progress", rawInput: t.args })
              : update(client, sid, {
                  sessionUpdate: "tool_call_update",
                  toolCallId,
                  status: t.error ? "failed" : "completed",
                  rawOutput: t.error ? { error: t.error } : t.result,
                }));
          },
        });
        events.push(...turn.events);
        session.history = turn.history.slice(-20);
        session.pendingAction = turn.pendingAction;
        log(`tura: tryb=${turn.strategy ?? "native"}, akcje=${turn.actions.length}${turn.fallback ? ", fallback" : ""}`);

        await streamText(client, sid, turn.response.say, signal);
        if (turn.response.citations.length) {
          await streamText(client, sid, `\n\n_Źródła: ${turn.response.citations.join(", ")}_`, signal);
        }

        for (const v of turn.actions) {
          if (signal.aborted) break;
          if (!v.ok) {
            // odrzucenia przez zabezpieczenia (bez prośby, brak godziny) są tylko w dzienniku — odpowiedź już o to pyta
            if (!v.errors.some((e) => /bez prośby|brak godziny/.test(e))) {
              await streamText(client, sid, `\n\nOdrzucono niepoprawną akcję: ${v.errors.join("; ")}.`, signal);
            }
            continue;
          }
          if (isProfileWriteAction(v.action)) {
            await handleWrite(client, session, v.action, events, signal);
          } else {
            const what = NON_DESKTOP_ACTIONS[v.action.type] ?? v.action.type;
            await streamText(client, sid, `\n\n(Akcja „${what}” działa tylko w aplikacji na telefonie — tu jej nie wykonuję.)`, signal);
          }
        }
      } catch (e) {
        if (signal.aborted) {
          stopReason = "cancelled";
        } else {
          const msg = (e as Error).message;
          log("błąd tury:", msg);
          const hint = /fetch failed|ECONNREFUSED/i.test(msg)
            ? " Czy Ollama działa (ollama serve) i model jest pobrany?"
            : "";
          await update(client, sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Błąd agenta: ${msg}.${hint}` } });
        }
      } finally {
        reqSignal.removeEventListener("abort", onReqAbort);
        if (session.abort === ac) session.abort = null;
        if (signal.aborted) stopReason = "cancelled";
        try {
          await opts.store.appendEvents(events);
        } catch (e) {
          log("nie udało się zapisać dziennika:", (e as Error).message);
        }
      }
      return { stopReason };
    });

  return app;
}

function promptText(blocks: ContentBlock[]): string {
  return blocks
    .map((b) => {
      if (b.type === "text") return b.text;
      if (b.type === "resource" && "text" in b.resource) return `\n[Załącznik ${b.resource.uri}]\n${b.resource.text}`;
      if (b.type === "resource_link") return `[link: ${b.uri}]`;
      return "";
    })
    .join("")
    .trim();
}

/** Uruchamia agenta na stdin/stdout procesu. Zwraca promise zamknięcia połączenia. */
export function serveAcpStdio(opts: AcpAgentOptions): Promise<void> {
  const stream = ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as unknown as ReadableStream<Uint8Array>,
  );
  const conn = createAcpAgent(opts).connect(stream);
  log("gotowy (stdio)");
  return conn.closed;
}
