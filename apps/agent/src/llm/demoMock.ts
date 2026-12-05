/**
 * Provider demo/testowy (KOTWICA_LLM=mock): bez Ollamy, deterministyczny.
 * Służy do testu protokołu ACP i ścieżki zgody na zapis — NIE do prezentacji.
 *  - „dodaj …”  → proponuje create_task (jutro 10:00, przychodnia)
 *  - inne       → woła get_today_plan na jutro, potem streszcza wynik
 */
import { MockProvider, localDate, type ChatRequest } from "@kotwica/core";

export function createDemoMockProvider(): MockProvider {
  return new MockProvider({
    id: "mock",
    model: "demo-mock",
    replies: [(req: ChatRequest) => reply(req)],
  });
}

function reply(req: ChatRequest) {
  const msgs = req.messages;
  const lastUserIdx = msgs.map((m) => m.role).lastIndexOf("user");
  const user = msgs[lastUserIdx]?.content.toLowerCase() ?? "";
  const after = msgs.slice(lastUserIdx + 1);
  const toolMsg = after.find((m) => m.role === "tool");
  const offset = msgs[0]?.content.match(/T10:00:00([+-]\d\d:\d\d)/)?.[1] ?? "+01:00";
  const today = msgs[0]?.content.match(/Dziś jest [^,]+, (\d{4}-\d{2}-\d{2})/)?.[1] ?? localDate(new Date().toISOString());
  const tomorrow = addDays(today, 1);

  if (/dodaj|zapisz/.test(user)) {
    return JSON.stringify({
      say: `Proponuję zapisać wizytę w przychodni jutro (${tomorrow}) o 10:00. Proszę potwierdzić.`,
      citations: ["profile.places[clinic]"],
      actions: [
        {
          type: "create_task",
          args: { title: "Wizyta u lekarza", dueAt: `${tomorrow}T10:00:00${offset}`, placeId: "clinic", why: "kontrola (test ACP)" },
        },
      ],
    });
  }
  if (req.tools?.length && !toolMsg) {
    if (/dziennik|alarm/.test(user)) return { text: "", toolCalls: [{ id: "call_1", name: "get_event_log", arguments: { date: today } }] };
    return { text: "", toolCalls: [{ id: "call_1", name: "get_today_plan", arguments: { date: tomorrow } }] };
  }
  if (toolMsg) {
    const r = JSON.parse(toolMsg.content) as {
      tool?: string;
      data?: { items?: { time: string; title: string }[]; events?: { time?: string; ts?: string; type: string }[] };
      source?: string[];
    };
    if (r.tool === "get_event_log") {
      const evs = r.data?.events ?? [];
      const say = evs.length ? `Dziennik z ${today}: ` + evs.map((e) => `${e.time ?? e.ts?.slice(11, 16) ?? "?"} ${e.type}`).join("; ") + "." : `Brak zdarzeń z ${today}.`;
      return JSON.stringify({ say, citations: r.source ?? [], actions: [] });
    }
    const items = r.data?.items ?? [];
    const say = items.length
      ? `Plan pana Jana na ${tomorrow}: ` + items.map((i) => `${i.time} ${i.title}`).join("; ") + "."
      : `Na ${tomorrow} nie ma zaplanowanych zadań.`;
    return JSON.stringify({ say, citations: r.source ?? [], actions: [] });
  }
  return JSON.stringify({ say: "Tryb testowy (mock).", citations: [], actions: [] });
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
