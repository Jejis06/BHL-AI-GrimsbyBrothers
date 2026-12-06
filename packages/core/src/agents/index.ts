/**
 * Rejestr agentów Wracamy: 6 agentów, 2 urządzenia, 0 chmury.
 * Używany w README/panelu i jako mapa „agent → moduł” dla osób (i agentów) czytających kod.
 */
export interface AgentSpec {
  id: "guardian" | "interpreter" | "navigator" | "liaison" | "tracker" | "chronicler";
  name: string;
  device: "phone" | "caregiver";
  /** Moduł w packages/core/src. */
  module: string;
  role: string;
  /** Jak decyduje: kod deterministyczny, model decyzyjny (klasyfikacja), model językowy (tekst). */
  engine: ("code" | "decision-model" | "llm")[];
  worksOffline: true;
}

export const AGENTS: readonly AgentSpec[] = [
  { id: "guardian", name: "Strażnik", device: "phone", module: "triggers + escalation + decision", role: "wykrywa złą trasę, nieznane miejsce, spóźnienie, wyjście w nocy; prowadzi drabinę L0–L4", engine: ["code"], worksOffline: true },
  { id: "interpreter", name: "Tłumacz", device: "phone", module: "interpreter", role: "wypowiedź pacjenta → intencja → 2–4 klikane opcje z zamkniętej listy", engine: ["decision-model", "code"], worksOffline: true },
  { id: "navigator", name: "Nawigator", device: "phone", module: "navigator", role: "trasa piesza po ulicach (A* na grafie OSM) do domu lub zatwierdzonego miejsca", engine: ["code"], worksOffline: true },
  { id: "liaison", name: "Łącznik", device: "phone", module: "liaison", role: "kogo powiadomić i jaki SMS (fakty z kodu, położenie tylko za zgodą)", engine: ["code", "decision-model"], worksOffline: true },
  { id: "tracker", name: "Tropiciel", device: "caregiver", module: "tracker + places", role: "„gdzie może być?”: ranking miejsc z planu, nawyków i historii; brief od modelu", engine: ["code", "llm"], worksOffline: true },
  { id: "chronicler", name: "Kronikarz", device: "caregiver", module: "chronicle + agent", role: "raport dla policji, podsumowanie dnia, plan na jutro", engine: ["code", "llm"], worksOffline: true },
];
