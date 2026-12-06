# Prompty dla agentów — wklejajcie kolejno

**Kto jest kim:**
- **Osoba A — Mobile** (`apps/mobile`)
- **Osoba B — Core/Desktop** (`packages/core`, `apps/agent`, `apps/panel`, `docs`, `data`)

**Kolejność:**
1. Jedna osoba (ta, która ma repo na pulpicie) wkleja **PROMPT 0 (INIT)**. Druga w tym czasie robi `git clone` i czyta `docs/SPEC.md`.
2. Po pushu INIT na `main` druga osoba robi `git pull` i `npm install`.
3. Obie osoby wklejają swoje prompty **równolegle**: A1 → A2 → A3 → A4 oraz B1 → B2 → B3 → B4 → B5.
4. Następny prompt dopiero po zmergowaniu poprzedniego PR. Przed każdym: `git checkout main && git pull`.

Każdy prompt zaczyna się od zdania o SPEC, bo nowa sesja agenta nie pamięta poprzedniej.

---

## PROMPT 0 — INIT (jedna osoba, ~30 min)

```
Przeczytaj CLAUDE.md i docs/SPEC.md. Robisz INIT monorepo, na którym dwie osoby będą równolegle budować feature'y. Pracujesz bezpośrednio na main (to jedyny wyjątek).

Zrób:
1. npm workspaces w root package.json: packages/*, apps/*. Skrypty z CLAUDE.md (typecheck, test, mobile, ios, agent, agent:serve, panel). tsconfig.base.json (strict, ESM). .gitignore (node_modules, *.gguf, .env*, ios/, android/ w apps/mobile, dist, .expo). .editorconfig. Node >= 20.
2. packages/core (nazwa paczki @kotwica/core), TypeScript + zod + vitest. Zaimplementuj KONTRAKT z SPEC §3–§7 jako typy i sygnatury:
   - src/brand.ts (APP_NAME = "Wracamy")
   - src/schema: Profile, Contact, Place, Routine, Task, Medical, Preferences, Thresholds, Event (zod + eksport typów)
   - src/tools: definicje narzędzi read-only z §4 (nazwa, opis PL, JSON schema argumentów) + funkcje implementujące je na obiekcie Profile i kontekście (pełne implementacje, to proste odczyty; każdy wynik ma pole source)
   - src/actions: typy akcji z §4 (discriminated union), zod schematy, flaga requiresConfirmation; validateAction() może być stubem z TODO
   - src/triggers, src/escalation: typy wejścia/wyjścia + funkcje-stuby rzucające "not implemented" z TODO(B2)
   - src/agent: typ AgentResponse {say, citations, actions}, JSON schema tej odpowiedzi, sygnatura runAgentTurn(provider, profile, context, history, userText) – stub
   - src/llm: interfejs LLMProvider z §7 + MockProvider (zwraca zaszytą odpowiedź) do testów i do pracy offline dla osoby A
   - src/prompts: buildSystemPrompt(profile, guidelines) – wstępna wersja PL wg §7
   - src/geo: haversine distance, bearing → kierunek PL (północ, północny wschód…), isInside(place, lat, lng)
   - src/log: typy zdarzeń + createEvent()
   - src/index.ts eksportuje wszystko
   - kilka testów vitest (geo, schema parsuje profil z data/)
3. data/profiles/jan-kowalski.json – syntetyczny profil wg SPEC §3 (Warszawa, Mokotów, realistyczne współrzędne, córka Anna, syn Piotr, koleżanka Ewa, przychodnia z opisem „zielony szyld”, apteka, targ; 3 nawyki, 3 zadania na najbliższe dni względem 2026-12-06). Musi przechodzić walidację zod.
4. apps/mobile: npx create-expo-app@latest (TypeScript, szablon blank/expo-router), nazwa @kotwica/mobile, zależność od @kotwica/core (workspace). Upewnij się, że Metro rozwiązuje paczkę z monorepo. Jeden ekran pokazujący imię z profilu przez @kotwica/core (import JSON z data/ lub kopia w assets). NIE instaluj jeszcze llama.rn (to A1).
5. apps/agent: Node + TS (tsx), nazwa @kotwica/agent, zależność od @kotwica/core. src/index.ts z placeholderem i komentarzem TODO(B1) ACP. apps/agent/acp.example.json – placeholder.
6. apps/panel: placeholder (README: „panel opiekuna – B4, Lovable/Vite”).
7. docs/DATASET.md – szkielet wg SPEC §11. README.md – opis projektu, struktura, komendy, link do SPEC.
8. npm install, npm run typecheck i npm test muszą przejść. Sprawdź, że apps/mobile startuje (npx expo start bez błędów bundlera – wystarczy, że Metro zbuduje bundle).
9. Commit "chore: init monorepo and core contract" i git push origin main.

Na koniec wypisz: co powstało, jakie stuby czekają na kogo (A/B) i ewentualne problemy.
```

---

## OSOBA A — MOBILE

### A1 — Lokalny LLM na telefonie (CHECKPOINT 19:00) · branch `feat/mobile-llm`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§2, §7). Jesteś Osobą A (Mobile), pracujesz tylko w apps/mobile. Utwórz branch feat/mobile-llm od aktualnego main.

Cel: uruchomić lokalny LLM w aplikacji Expo przez llama.rn, z implementacją LLMProvider z @kotwica/core.
1. Sprawdź aktualne README llama.rn (wymaga New Architecture; Expo development build, nie Expo Go; konfiguracja expo-build-properties / plugin). Zainstaluj i skonfiguruj.
2. src/llm/LocalLlamaProvider.ts implementujący LLMProvider (id "local"): ładowanie modelu GGUF z katalogu dokumentów, chat z messages, obsługa jsonSchema (structured output) i tools, usage + latencyMs, Metal na iOS (n_gpu_layers).
3. Ekran/komponent pobierania modelu przy pierwszym uruchomieniu (expo-file-system, pasek postępu) z Hugging Face: domyślnie speakleash/Bielik-1.5B-v3.0-Instruct-GGUF (wybierz Q4_K_M lub najbliższy dostępny plik – sprawdź listę plików w repo HF), opcjonalnie Bielik-4.5B-v3.0-Instruct-GGUF. Konfiguracja URL-i w jednym pliku.
4. Model ładowany do pamięci zaraz po starcie aplikacji (singleton), status gotowości w UI.
5. Ekran testowy: pole tekstowe → odpowiedź modelu + czas odpowiedzi. Test structured output: wymuś AgentResponse JSON schema z core i pokaż sparsowany wynik.
6. Fallback: jeśli model się nie ładuje, provider zwraca błąd, a aplikacja używa MockProvider z core (później ollama-lan).
7. Zbuduj i uruchom w symulatorze iOS (npx expo run:ios). Opisz mi, jak wgrać na fizyczny iPhone przez Xcode z darmowym Apple ID (signing team, Extended Virtual Addressing jeśli potrzebne i dostępne).
8. typecheck, commit, rebase na origin/main, push, PR.

Raportuj: czy model odpowiada, ile trwa pierwsza odpowiedź, ile zajmuje RAM. To jest checkpoint – jeśli coś blokuje dłużej niż ~1,5 h, powiedz mi od razu.
```

### A2 — Ekrany główne, czat z agentem, TTS · branch `feat/mobile-ui`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§1, §4, §5). Jesteś Osobą A (Mobile), tylko apps/mobile. Branch feat/mobile-ui od aktualnego main.

Cel: główne UI dla pacjenta.
1. Ekran główny: 4 duże kafelki (Kim jestem / Dokąd idę / Wróć do domu / Zadzwoń), duża czcionka (preferences.fontScale), wysoki kontrast, forma zwracania się z profilu. Kafelki działają BEZ LLM – z szablonów i narzędzi core (get_identity, get_today_plan, get_route_home, get_contacts).
2. Ekran rozmowy: wpisywanie tekstu (STT później), odpowiedź agenta przez runAgentTurn z @kotwica/core i aktywny LLMProvider. Jeśli runAgentTurn to jeszcze stub (B2 w toku) – użyj lokalnego, tymczasowego adaptera, który woła provider z buildSystemPrompt + JSON schema AgentResponse, z wyraźnym TODO do podmiany.
3. Pokazuj cytowania (citations) dyskretnie pod odpowiedzią, np. „źródło: profil → kontakty”.
4. TTS: expo-speech, język pl-PL, czytanie każdej odpowiedzi (przełącznik wyciszenia).
5. Potwierdzanie akcji: jeśli AgentResponse zawiera akcję z requiresConfirmation, pokaż kartę „Zapisuję: … Zgadza się?” z TAK/NIE, przeczytaj ją na głos. Dopiero po TAK wykonaj (zapis do lokalnego storage).
6. Storage: profil + zadania + dziennik zdarzeń lokalnie (expo-sqlite lub AsyncStorage/JSON – wybierz prostsze), profil startowy z data/profiles/jan-kowalski.json. Każda interakcja → event do dziennika (createEvent z core).
7. Prosty ekran ustawień: wybór providera (local / ollama-lan z polem URL / gemini z kluczem w secure storage), wybór modelu.
8. typecheck, commit, rebase, push, PR.
```

### A3 — Geofence, powiadomienia, poranny check-in · branch `feat/mobile-monitoring`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§6). Jesteś Osobą A (Mobile), tylko apps/mobile. Branch feat/mobile-monitoring od aktualnego main.

Cel: proaktywny monitoring zgodny z SPEC §6, cross-platform.
1. expo-location: uprawnienia (foreground + background), geofencing regionów dla: domu, celu aktywnego zadania/objazdu, znanych miejsc (limit iOS 20 regionów – wybierz najważniejsze). expo-task-manager do zadań w tle. Na Androidzie usługa foreground ze stałym powiadomieniem „Teraz: <zadanie>” (= stała karta zadania).
2. Próbki lokalizacji → dziennik (location_sample, rzadko, oszczędzaj baterię).
3. Wyzwalacze: wołaj funkcje z @kotwica/core/triggers (T1–T4) z bieżącym kontekstem. Jeśli są jeszcze stubami, zrób cienką lokalną implementację z TODO do podmiany.
4. expo-notifications: powiadomienie „Czy pamięta Pan, dokąd Pan idzie?” przy wyzwalaczu. Dotknięcie → aplikacja otwiera ekran alarmu: pytanie czytane TTS-em, przyciski „Pamiętam” / „Nie pamiętam” / „Zmieniłem plan” + pole odpowiedzi. Odpowiedź → interpreter (agent) → drabina eskalacji z core/escalation → akcja (snooze, przypomnienie L2, kontakt L3, karta ICE L4).
5. T5 poranny check-in: codzienne powiadomienie o preferences.morningCheckInTime. Ekran: najpierw lista zaplanowanych zadań i nawyków na dziś, potem pytanie „Co Pan dziś planuje?” → planista (agent) → akcje create_task/add_detour z potwierdzeniem. Brak reakcji → jedno ponowienie po 60 min.
6. Tryb DEV: przełącznik „symulowana lokalizacja” (wybór punktu z listy lub odtwarzanie trasy z pliku GPX z data/gpx/), żeby testować w symulatorze i robić demo.
7. typecheck, commit, rebase, push, PR.
```

### A4 — Karta ICE, droga do domu, szlify · branch `feat/mobile-ice`
```
Przeczytaj CLAUDE.md i docs/SPEC.md. Jesteś Osobą A (Mobile), tylko apps/mobile. Branch feat/mobile-ice od aktualnego main.

1. Karta ICE (pełny ekran, dostępna też z ekranu głównego jednym przyciskiem): „Nazywam się …, mam chorobę Alzheimera, mieszkam …, proszę zadzwonić do …” + przycisk połączenia, leki i alergie z medical. Opcja głośnego odczytu dla przechodnia.
2. „Wróć do domu”: duża strzałka kierunku (kompas z expo-location heading + bearing z core/geo), odległość, adres i opis domu. Działa offline.
3. Połączenia: call_contact → Linking tel:/sms: z potwierdzeniem; gdy brak sieci – event w kolejce i komunikat.
4. Stała karta bieżącego zadania: spójne powiadomienie stałe na Androidzie i aktualizowane powiadomienie na iOS.
5. Przejrzyj UX pod osobę starszą: rozmiary, kontrast, brak żargonu, brak „błąd”/„nieprawidłowe”. Popraw.
6. (Stretch, tylko jeśli wszystko inne działa) Live Activity na iOS jako opcjonalny adapter.
7. typecheck, commit, rebase, push, PR.
```

---

## OSOBA B — CORE / DESKTOP

### B1 — ACP w JetBrains Air · branch `feat/agent-acp`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§8). Jesteś Osobą B (Core/Desktop). Branch feat/agent-acp od aktualnego main. Obszar: apps/agent.

Cel: agent mówiący ACP (Agent Client Protocol) po stdio, uruchamialny w JetBrains Air. Ma działać, nie musi być rozbudowany.
1. Sprawdź aktualną specyfikację ACP (agentclientprotocol.com) i oficjalne SDK TypeScript na npm (@agentclientprotocol/sdk lub dawniej @zed-industries/agent-client-protocol – zweryfikuj). Sprawdź w dokumentacji JetBrains format ~/.jetbrains/acp.json.
2. apps/agent/src/acp.ts: initialize, session/new, session/prompt ze streamowaniem odpowiedzi (session/update), cancel. Wszystkie logi na stderr (stdout tylko dla protokołu!).
3. Na start: odpowiedzi przez OllamaProvider (src/llm/OllamaProvider.ts implementujący LLMProvider z core; http://localhost:11434, model z env KOTWICA_MODEL, domyślnie Bielik 4.5B – podaj komendę ollama pull/run). Narzędzia z @kotwica/core działające na data/profiles/jan-kowalski.json.
4. Zapis (np. „dodaj wizytę”) → session/request_permission → po zgodzie zapis do pliku profilu + event w dzienniku.
5. apps/agent/acp.example.json + instrukcja w README (gdzie skopiować, jak uruchomić w Air). Skrypt npm run agent.
6. Przetestuj lokalnie prostym klientem/skryptem stdio, a potem opisz mi kroki testu w Air.
7. typecheck, commit, rebase, push, PR.
```

### B2 — Mózg w core: akcje, wyzwalacze, eskalacja, pętla agenta · branch `feat/core-brain`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§4, §5, §6). Jesteś Osobą B. Branch feat/core-brain od aktualnego main. Obszar: packages/core. NIE łam publicznych sygnatur z INIT – tylko je implementuj (zmiany addytywne).

1. actions: validateAction(action, profile) – zod + reguły (np. dueAt w przyszłości, placeId istnieje, pacjent może edytować tylko source: patient). applyAction(profile, action) → nowy profil (immutable) + eventy.
2. triggers: T1–T5 jako czyste funkcje (input: profile, now, lokalizacja + historia próbek, stan snooze) → lista wyzwolonych alarmów z powodem. Progi z preferences.thresholds.
3. escalation: maszyna stanów L0–L4 z przejściami ze SPEC §6 (wejścia: alarm, klasyfikacja odpowiedzi, timeout, dostępność sieci) → następny poziom + akcje do wykonania.
4. agent: runAgentTurn(provider, profile, context, history, userText, mode) dla trybów: chat, interpret_answer (zwraca klasyfikację remembers|forgot|confused|changed_plan|no_answer), morning_plan, daily_summary. Pętla: system prompt + RAG → model → tool calls (max 3 rundy) → AgentResponse w JSON schema → walidacja: odrzuć akcje spoza whitelisty, wymuś citations dla faktów (jeśli brak, dołącz źródła z użytych narzędzi), fallback na szablon przy niepoprawnym JSON.
5. Logowanie: każde wywołanie LLM, narzędzia i akcji → createEvent.
6. Testy vitest dla actions, triggers, escalation (scenariusze z SPEC §14) i dla agent z MockProvider.
7. typecheck, test, commit, rebase, push, PR. W opisie PR wypisz, które stuby zostały zastąpione (żeby Osoba A mogła usunąć swoje tymczasowe adaptery).
```

### B3 — Providery i RAG · branch `feat/core-rag-providers`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§7, §11). Jesteś Osobą B. Branch feat/core-rag-providers od aktualnego main.

1. data/guidelines/: 4–6 plików .md z zasadami komunikacji z osobą z demencją (krótkie zdania, nie testować pamięci, nie zaprzeczać, uspokajać, jedna informacja naraz, forma grzecznościowa, orientacja w czasie i miejscu). Pisz WŁASNYMI słowami na podstawie publicznych źródeł (Alzheimer's Association, NHS, polskie stowarzyszenia alzheimerowskie) – na dole każdego pliku sekcja „Źródła” z linkami. Nagłówki sekcji = jednostki cytowania.
2. packages/core/src/rag: prosty indeks BM25/keywords (bez zależności natywnych), search_guidelines(query) → fragmenty z {file, section}. Wpięcie w buildSystemPrompt i narzędzie search_guidelines.
3. Gemini provider (awaryjny) w apps/agent (i jako czysta implementacja fetch w core/llm/gemini.ts, żeby mobile mogło go użyć): klucz z env/ustawień, structured output. Wyraźny komentarz: tylko syntetyczne dane.
4. Ollama-LAN: upewnij się, że OllamaProvider z core działa też z telefonu (fetch, konfigurowalny baseUrl).
5. Dopracuj prompt systemowy PL (SPEC §7) i przetestuj na Bieliku przez Ollamę na 10 przykładowych pytaniach (kim jestem, po co tu jestem, dodaj zadanie, nie pamiętam, idę do Ewy...). Zapisz wyniki w docs/eval.md (pytanie, odpowiedź, czy poprawne cytowanie, czas).
6. typecheck, test, commit, rebase, push, PR.
```

### B4 — Sync server + panel opiekuna · branch `feat/panel-sync`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§9). Jesteś Osobą B. Branch feat/panel-sync od aktualnego main.

1. apps/agent --serve (npm run agent:serve): HTTP na 0.0.0.0, endpointy z SPEC §9, token z env, CORS dla panelu, stan w plikach JSON w data/state/ (gitignore). Walidacja przez schematy z core. Logika merge: profil od opiekuna wygrywa, zadania pacjenta i eventy dopisywane po id.
2. Endpoint /pairing zwraca URL + token, a panel pokazuje go jako QR.
3. apps/panel: Vite + React + TS (albo import projektu z Lovable, jeśli go wygenerujemy – wtedy dostosuj do API). Widoki: profil (identity, kontakty, miejsca z lat/lng, nawyki, zadania, medical, preferencje i progi), dziennik zdarzeń (tabela, filtr po typie), QR parowania. Czytelnie, bez fajerwerków – to „one-time show”.
4. Krótka instrukcja w README: jak sparować telefon (Osoba A doda ekran skanowania QR i klienta sync – opisz API w docs/sync-api.md).
5. typecheck, commit, rebase, push, PR.
```

### B5 — Dokumentacja i materiały do demo · branch `docs/final`
```
Przeczytaj CLAUDE.md i docs/SPEC.md (§11, §14). Jesteś Osobą B. Branch docs/final od aktualnego main.

1. docs/DATASET.md – pełny opis zbiorów danych (wymóg regulaminu!): syntetyczne profile (jak powstały), OpenStreetMap (ODbL), wytyczne (źródła), trasy GPX, modele (Bielik – licencja, źródło), co jest fikcyjne.
2. data/gpx/: 3 trasy GPX w Warszawie pod scenariusze demo z SPEC §14 (zła strona, objazd do Ewy, noc).
3. README.md: opis, architektura (diagram ASCII lub mermaid), jak uruchomić każdy element, ACP w Air krok po kroku, tryby LLMProvider i uczciwa notka o Gemini jako awaryjnym.
4. docs/ARCHITECTURE.md: decyzje projektowe i dlaczego (fakty z profilu, whitelist akcji, kod wykrywa – LLM interpretuje, offline-first, cross-platform).
5. Sprawdź, że npm install && npm run typecheck && npm test przechodzą na czystym klonie.
6. commit, rebase, push, PR.
```

---

## Wspólne — podłączenie sync w aplikacji (Osoba A, po B4)
```
Przeczytaj CLAUDE.md, docs/SPEC.md §9 i docs/sync-api.md. Jesteś Osobą A. Branch feat/mobile-sync. Dodaj w apps/mobile: ekran parowania (skan QR przez expo-camera), klienta sync (GET profil, POST eventy i zadania pacjenta), automatyczną synchronizację przy starcie i co kilka minut, gdy serwer jest osiągalny; status „ostatnia synchronizacja”. typecheck, commit, rebase, push, PR.
```

---

## Model decyzyjny w aplikacji (Osoba A, po merge `feat/core-decision`) · branch `feat/mobile-decision`
```
Przeczytaj CLAUDE.md, docs/SPEC.md (§1, §4, §5, §6, §7) i docs/DECISION.md. Jesteś Osobą A. Zintegruj model decyzyjny wg docs/DECISION.md na branchu feat/mobile-decision (od aktualnego main). Obszar: tylko apps/mobile/**.

1. Każde wejście drabiny (wyzwalacz T1–T5, odpowiedź pacjenta, tick, zmiana sieci) przechodzi przez: nextEscalation (baza) → requestDecision (tylko na pierwszym planie i gdy model local jest ready; timeoutMs wg tabeli w DECISION.md dla 15 Pro / 13 mini) → guardDecision.
2. W tle tylko nextEscalation (bez ładowania modelu).
3. Wykonuj wyłącznie g.transition.effects (render EscalationEffect: ask, remind, suggest_route_home, contact_caregiver, queue_message, show_ice_card, speak, snooze).
4. Dla g.confirmations pokaż dialog z confirmationPrompt(); po „tak” applyAction() / połączenie; wynik do dziennika.
5. Dopisuj do dziennika zdarzenia llm_call (onEvent) i wszystkie g.transition.events.
6. Nie podejmuj decyzji o poziomie samodzielnie, nie omijaj guardDecision, nie dodawaj akcji spoza whitelisty. Potrzebna zmiana w core → minimalny osobny PR (zasady w DECISION.md, „Podział ról botów”).
7. Ekran testowy: przycisk symulujący odpowiedź pacjenta i podgląd GuardResult (accepted, rejectedReason, level, say, notes).
8. typecheck, test, commit, rebase, push, PR.
```
