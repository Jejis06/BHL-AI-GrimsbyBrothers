# @kotwica/agent — agent ACP dla JetBrains Air

Proces Node, który mówi **ACP (Agent Client Protocol)** po stdio. Opiekun albo deweloper rozmawia z nim w JetBrains Air (lub AI Assistant) i pyta o dzień pacjenta. Odpowiedzi daje lokalny model (Bielik przez Ollamę). Fakty pochodzą wyłącznie z narzędzi `@kotwica/core`, które czytają profil `data/profiles/*.json`.

- SDK: [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk) 2.x (stary `@zed-industries/agent-client-protocol` jest deprecated). Protokół v1.
- Obsługiwane metody: `initialize`, `session/new`, `session/prompt`, `session/cancel`. Strumień idzie przez `session/update`: `tool_call`, `tool_call_update` i `agent_message_chunk`.
- Zapis do profilu (`create_task`, `update_task_status`) najpierw pyta o zgodę przez `session/request_permission`. Dopiero po kliknięciu „Zapisz” agent zapisuje plik profilu (`version+1`) i dopisuje zdarzenie `action_confirmed` do dziennika. Po „Odrzuć” dopisuje `action_rejected`.
- Dziennik czarnej skrzynki leży w `data/logs/<profil>.events.jsonl` (tylko dopisywanie, poza gitem). Trafiają tam też `llm_call`, `tool_call` i `action_proposed`.
- stdout to wyłącznie protokół. Wszystkie logi idą na stderr.

> Pętla agenta to `runAgentTurn` z `@kotwica/core` (ta sama co na telefonie), zapis to `validateAction` + `applyAction` z core. Agent dokłada tylko prompt trybu operatora ([src/prompt.ts](src/prompt.ts)), dziennik jako narzędzie `get_event_log` i I/O plików ([src/store.ts](src/store.ts)).

## 1. Model: Ollama + Bielik 4.5B

```bash
brew install ollama
```

```bash
ollama serve
```

W drugim terminalu pobierz model. To oficjalny build SpeakLeash w bibliotece Ollamy, Q8_0, około 5 GB:

```bash
ollama pull SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0
```

Szybki test modelu:

```bash
ollama run SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 "Przedstaw się jednym zdaniem."
```

Inny model wybierzesz przez `KOTWICA_MODEL`, np. plan B `qwen3:4b`. Jeśli model nie obsługuje narzędzi w Ollamie (Ollama zwraca „does not support tools”), agent sam przechodzi w tryb **prefetch**. Wtedy kod wywołuje narzędzia read-only (tożsamość, kontakty, plan na 7 dni, miejsca, dziennik) i wkleja wyniki razem ze źródłami. Model tylko układa z nich odpowiedź i proponuje akcje.

## 2. Uruchomienie i test bez IDE

```bash
npm run agent
```

Agent czeka na JSON-RPC na stdin. Do testu służy prosty klient stdio, który robi to samo co Air. Działa na **kopii** profilu w katalogu tymczasowym:

```bash
npm run acp:smoke -w @kotwica/agent
```

To polecenie używa `KOTWICA_LLM=mock`, czyli deterministycznego providera bez modelu. Sprawdza protokół, `tool_call`, zgodę i zapis. Na końcu wypisuje `SMOKE OK`.

```bash
KOTWICA_LLM=ollama-lan npm run acp:smoke -w @kotwica/agent -- "Jakie zadania ma pan Jan jutro?"
```

```bash
ACP_SMOKE_REJECT=1 npm run acp:smoke -w @kotwica/agent
```

Ostatnie polecenie testuje ścieżkę „Odrzuć”.

| Zmienna | Domyślnie | Opis |
|---|---|---|
| `KOTWICA_LLM` | `ollama-lan` | `mock` = test bez modelu |
| `KOTWICA_MODEL` | `SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0` | model w Ollamie |
| `OLLAMA_HOST` / `KOTWICA_OLLAMA_URL` | `http://localhost:11434` | adres Ollamy |
| `KOTWICA_PROFILE` | `data/profiles/jan-kowalski.json` | profil (agent zapisuje do niego po zgodzie) |
| `KOTWICA_LOG` | `data/logs/<profil>.events.jsonl` | dziennik zdarzeń |
| `KOTWICA_NOW` | teraz | stały „teraz” (ISO z offsetem) na demo |
| `KOTWICA_TOOLS` | auto | `0` = model bez tool calls, od razu tryb prefetch (oszczędza jedno zapytanie) |

## 3. JetBrains Air

1. Skopiuj wpis z [acp.example.json](acp.example.json) do `~/.jetbrains/acp.json` (macOS: `/Users/<user>/.jetbrains/acp.json`). Jeśli plik już istnieje, **dopisz** klucz `"Wracamy"` do istniejącego `agent_servers`, nie nadpisuj całego pliku. W Air ten sam plik otworzysz tak: chevron przy widżecie agenta → **Manage Agents** → **Edit acp.json**.
2. Podmień `/ABSOLUTNA/SCIEZKA/DO/REPO` na ścieżkę do repo, a `command` na wynik `which node`. IDE uruchamia proces bez PATH z shella, więc ścieżki muszą być absolutne.
3. Zrestartuj IDE. Wybierz **Wracamy** w widżecie agenta i zacznij sesję.
4. Przykładowe pytania:
   - „Jakie zadania ma pan Jan jutro?” — w czacie widać wywołania narzędzi (`get_today_plan`) i odpowiedź ze źródłami.
   - „Dodaj wizytę u dr Nowak w czwartek 10:00 w przychodni” — Air pokazuje prośbę o zgodę z opisem zadania. „Zapisz” zapisuje zadanie w `data/profiles/jan-kowalski.json`.
   - „Pokaż dziennik alarmów z dziś” — agent czyta dziennik przez `get_event_log`.

Jeśli agent się nie pojawia, sprawdź składnię JSON, ścieżki absolutne i to, czy w repo zrobiono `npm install`. Logi agenta (stderr) Air pokazuje w logach ACP / idea.log.
