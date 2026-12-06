# AGENTS.md — przewodnik po kodzie dla agentów AI i recenzentów

Wracamy to lokalny system wieloagentowy dla osób z chorobą Alzheimera i ich opiekunów, działający w blackoucie bez internetu. **6 agentów, 2 urządzenia, 0 chmury.** Ten plik mówi, gdzie co jest i jak to sprawdzić. Instrukcje pracy w repo dla agentów-programistów: [CLAUDE.md](CLAUDE.md).

## Szybka weryfikacja

```bash
npm ci --ignore-scripts && npm run typecheck && npm test
```

```bash
npm run acp:smoke -w @kotwica/agent
```

- `npm test`: 162 testy vitest w `packages/core` (agenci, routing na prawdziwym OSM, wykrywanie miejsc na historii 14 dni, trasy GPX przez wyzwalacze, strażnicy halucynacji).
- `acp:smoke`: klient ACP po stdio, ten sam protokół co JetBrains (initialize → session/new → session/prompt → session/request_permission).
- Ewaluacje na prawdziwych modelach: [docs/eval.md](docs/eval.md). Skrypty: `apps/agent/scripts/eval.ts` (Bielik, 13 scenariuszy rozmowy) i `apps/agent/scripts/eval-intents.ts` (model decyzyjny, 57 wypowiedzi).

## Agenci → kod

| Agent | Urządzenie | Moduł | Jak decyduje | Testy |
|---|---|---|---|---|
| **Strażnik** — wykrywa złą trasę, nieznane miejsce, spóźnienie, noc; drabina L0–L4 | telefon | `packages/core/src/triggers`, `escalation`, `decision` | kod; model może zaproponować krok, strażnik `guardDecision` zatwierdza | `triggers.test.ts`, `escalation.test.ts`, `decision.test.ts`, `gpx-scenarios.test.ts` |
| **Tłumacz** — wypowiedź pacjenta → intencja → 2–4 klikane opcje | telefon | `packages/core/src/interpreter` | polski model embeddingowy (k-NN) + słowa kluczowe; opcje buduje kod | `agents.test.ts` |
| **Nawigator** — trasa piesza po ulicach offline | telefon | `packages/core/src/navigator`, dane `data/osm` | A* na grafie OSM, polecenia po polsku | `agents.test.ts`, `osm-routes.test.ts` |
| **Łącznik** — kogo powiadomić, gotowy SMS, położenie za zgodą | telefon | `packages/core/src/liaison` | kod (notatki, pora dnia, odległość) + stan od Tłumacza | `agents.test.ts` |
| **Tropiciel** — „gdzie może być?” bez lokalizacji na żywo | laptop opiekuna | `packages/core/src/tracker`, `places` | ranking liczy kod; lokalny LLM pisze brief | `agents.test.ts`, `history-learn.test.ts` |
| **Kronikarz** — raport dla policji, podsumowanie dnia, plan na jutro | laptop opiekuna | `packages/core/src/chronicle`, `tracker/tools.ts` | kod + lokalny LLM | `agents.test.ts`, `history-learn.test.ts` |

Rejestr agentów w kodzie: `packages/core/src/agents/index.ts`.

## Aplikacje (cienkie powłoki nad `@kotwica/core`)

- `apps/mobile`: Expo (iOS/Android). llama.rn uruchamia Bielika GGUF i model embeddingowy na telefonie. Są tu UI trybu kryzysowego, karta ICE, geofence i kolejka SMS.
- `apps/agent`:
  - agent **ACP po stdio** do JetBrains IDE (`src/acp.ts`, konfiguracja `apps/agent/acp.example.json` → `~/.jetbrains/acp.json`);
  - **serwer synchronizacji w LAN** (`src/serve.ts`: profil, dziennik, analityka, ranking, czat);
  - wspólna tura opiekuna (`src/caregiver.ts`).
- `apps/panel`: Vite + React. Mapa SVG z OSM, analityka, Tropiciel, raport dla policji, czat z lokalnym modelem, plan na jutro.

## Zabezpieczenia przed halucynacjami (gdzie są)

| Mechanizm | Plik |
|---|---|
| Fakty tylko z narzędzi, każde z polem `source` | `packages/core/src/tools/impl.ts` |
| Cytowania tylko istniejących elementów i tych wymienionych w odpowiedzi | `packages/core/src/agent/index.ts` (`sanitizeCitations`, `inferCitations`) |
| Whitelist akcji + walidacja zod + reguły (np. pacjent nie zmienia zadań opiekuna) | `packages/core/src/actions/index.ts` |
| Bramka intencji (akcja tylko na wyraźną prośbę) | `packages/core/src/agent/index.ts` (`ACTION_INTENT`) |
| Daty i godziny liczy kod, nie model | `packages/core/src/time.ts` (`dateFromText`, `timesFromText`), `normalizeTaskDates` |
| Bez godziny w prośbie nie ma zapisu, jest pytanie | `groundTaskFacts`, `pendingAction` |
| Procenty Tropiciela muszą zgadzać się z rankingiem | `packages/core/src/tracker/tools.ts` (`percentagesMatch`) |
| „ok” od Tłumacza wymaga wysokiej pewności | `packages/core/src/interpreter/index.ts` (`okMinConfidence`) |
| Strażnik decyzji modelu w drabinie eskalacji | `packages/core/src/decision` |
| Zapis tylko po zgodzie (ACP `session/request_permission`, karta „Zgadza się?”) | `apps/agent/src/acp.ts`, `apps/mobile` |
| Czarna skrzynka: każde wywołanie modelu, narzędzia, akcji i alarmu | `packages/core/src/log`, `data/logs/` |

## Dane

Wszystkie są syntetyczne albo otwarte. Opis jest w [docs/DATASET.md](docs/DATASET.md).
- `data/profiles`: profil pacjenta.
- `data/history`: 14 dni lokalizacji.
- `data/osm`: graf ulic, ODbL.
- `data/guidelines`: RAG.
- `data/gpx`: trasy demo.
- `data/eval`: zbiór testowy wypowiedzi.

## Decyzje architektoniczne

[docs/adr/](docs/adr/) i [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
