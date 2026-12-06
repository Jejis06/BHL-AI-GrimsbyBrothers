import { useEffect, useMemo, useState } from "react";
import { EventTypeSchema, type Event } from "@kotwica/core";
import type { SyncApi } from "./api";

const LABELS: Record<string, string> = {
  trigger_fired: "alarm",
  prompt_shown: "pytanie",
  patient_answer: "odpowiedź pacjenta",
  llm_call: "wywołanie modelu",
  tool_call: "narzędzie",
  action_proposed: "propozycja akcji",
  action_confirmed: "akcja potwierdzona",
  action_rejected: "akcja odrzucona",
  escalation_level: "eskalacja",
  location_sample: "lokalizacja",
  sync: "synchronizacja",
  decision_proposed: "decyzja modelu (propozycja)",
  decision_accepted: "decyzja przyjęta",
  decision_rejected: "decyzja odrzucona",
  intent_classified: "Tłumacz: intencja",
  crisis_options_shown: "Tłumacz: przyciski",
  crisis_option_chosen: "wybrana opcja",
  route_started: "Nawigator: start",
  route_arrived: "Nawigator: na miejscu",
  contact_drafted: "Łącznik: wiadomość",
  places_learned: "wykryte miejsca",
  search_ranked: "Tropiciel: ranking",
  report_generated: "Kronikarz: raport",
};

function summary(e: Event): string {
  const p = e.payload as Record<string, unknown>;
  switch (e.type) {
    case "trigger_fired":
      return `${p.trigger}: ${p.reason}`;
    case "escalation_level":
      return `L${p.from} → L${p.to}: ${p.reason}`;
    case "patient_answer":
      return `„${p.text ?? ""}”${p.classification ? ` → ${p.classification}` : " → Tłumacz"}`;
    case "action_proposed":
    case "action_confirmed":
    case "action_rejected": {
      const a = p.action as { type?: string } | undefined;
      return `${a?.type ?? "?"}${p.summary ? ` — ${p.summary}` : ""}${p.reason ? ` (${p.reason})` : ""}`;
    }
    case "llm_call":
      return `${p.provider} ${p.model ?? ""} · ${p.latencyMs} ms · ${p.promptTokens ?? "?"}+${p.completionTokens ?? "?"} tok`;
    case "tool_call":
      return `${p.name}${p.error ? ` — błąd: ${p.error}` : ""}`;
    case "intent_classified":
      return `${p.intent} (${p.method}, pewność ${Math.round(Number(p.confidence ?? 0) * 100)}%)${p.latencyMs !== undefined ? ` · ${Math.round(Number(p.latencyMs))} ms` : ""}`;
    case "crisis_options_shown":
      return Array.isArray(p.options) ? p.options.join(", ") : "";
    case "crisis_option_chosen":
      return String(p.optionId ?? "");
    case "route_started":
      return `do ${p.placeId ?? "celu"} · ${p.distanceM} m (${p.mode === "graph" ? "ulicami" : "linia prosta"})`;
    case "route_arrived":
      return `${p.placeId ?? "cel"}`;
    case "contact_drafted":
      return `do ${p.contactId} · ${p.channel}${p.includesLocation ? " · z położeniem" : ""}`;
    case "search_ranked":
      return Array.isArray(p.top) ? (p.top as { id: string; p: number }[]).map((x) => `${x.id} ${Math.round(x.p * 100)}%`).join(", ") : "";
    case "report_generated":
      return String(p.kind ?? "");
    case "sync":
      return `${p.what ?? ""} ${p.direction === "push" ? "z telefonu" : "do telefonu"}${p.version ? ` · profil v${p.version}` : ""}${Array.isArray(p.added) && p.added.length ? ` · +${p.added.length} zadań` : ""}`;
    default:
      return JSON.stringify(p).slice(0, 160);
  }
}

export function EventLog({ api }: { api: SyncApi }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [type, setType] = useState("");
  const [hideTech, setHideTech] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .events()
        .then((e) => alive && (setEvents(e), setError(null)))
        .catch((e: Error) => alive && setError(e.message));
    void load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api]);

  const rows = useMemo(
    () =>
      events
        .filter((e) => (type ? e.type === type : !hideTech || (e.type !== "llm_call" && e.type !== "tool_call" && e.type !== "location_sample")))
        .slice()
        // po czasie zdarzenia (najnowsze na górze), nie w kolejności dopisania — trasa GPX z demo ma inne daty
        .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts)),
    [events, type, hideTech],
  );

  return (
    <section>
      <h2>Dziennik zdarzeń (czarna skrzynka)</h2>
      <div className="bar">
        <label>
          Typ
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">wszystkie</option>
            {EventTypeSchema.options.map((t) => (
              <option key={t} value={t}>{LABELS[t] ?? t}</option>
            ))}
          </select>
        </label>
        <label style={{ flexDirection: "row", alignItems: "center" }}>
          <input type="checkbox" checked={hideTech} onChange={(e) => setHideTech(e.target.checked)} /> ukryj zdarzenia techniczne
        </label>
        <span>{rows.length} z {events.length} · odświeżanie co 5 s</span>
      </div>
      {error && <p className="err">{error}</p>}
      <table>
        <thead>
          <tr><th>Czas</th><th>Typ</th><th>Opis</th></tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td>{e.ts.slice(0, 10)} {e.ts.slice(11, 19)}</td>
              <td>{LABELS[e.type] ?? e.type}</td>
              <td>{summary(e)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
