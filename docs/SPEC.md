# SPEC — „Wracamy”: lokalny asystent pamięci dla osób z chorobą Alzheimera

> **Aktualizacja 6.12 (pivot):** Gemini usunięty (wszystko lokalnie, [ADR 0001](adr/0001-wszystko-lokalnie.md)). Tryb kryzysowy to 6 agentów na 2 urządzeniach: [ARCHITECTURE.md §0](ARCHITECTURE.md). Poniżej oryginalna specyfikacja z początku hackathonu; miejsca o Gemini są historyczne.

> Nazwa: **Wracamy** (dawniej robocza „Kotwica”). Nazwa dla użytkownika jest w `packages/core/src/brand.ts`; identyfikatory techniczne (`@kotwica/*`, `KOTWICA_*`, bundle id, `"app":"kotwica"` w QR) zostają.
> Hackathon BEST Hacking League — zadanie AI „Lokalni agenci: Modele Odporne na Kryzys”.
> Okno pracy: 5.12.2026 12:00 → 6.12.2026 12:00. Prezentacja mailem do **6.12 11:45**.

---

## 1. Problem i pomysł

Osoba z chorobą Alzheimera w trakcie „blackoutu pamięci” nie wie, kim jest, po co wyszła z domu ani dokąd idzie. Podczas **kryzysu infrastruktury** (brak prądu, sieci komórkowej, internetu, chmurowych API) sytuacja jest najgroźniejsza: opiekun nieosiągalny, aplikacje chmurowe martwe, otoczenie zmienione.

**Wracamy** to aplikacja mobilna z **lokalnym LLM na telefonie**, która:
- zna pacjenta (tożsamość, adres, bliscy, miejsca, nawyki, zadania) z ustrukturyzowanego profilu,
- odpowiada na pytania „kim jestem / po co wyszedłem / dokąd idę / jak wrócić”,
- **sama się odzywa**, gdy pacjent jest w nietypowym miejscu lub czasie („Czy pamięta Pan, dokąd Pan idzie?”),
- interpretuje odpowiedź i dobiera reakcję (wycisza się, przypomina, eskaluje, pokazuje kartę ICE),
- działa **w 100% offline** na co dzień i w kryzysie.

**Narracja na prezentację:** produkt do codziennego użytku, którego test odporności to blackout. Pierwsze 30 s prezentacji: scenariusz blackoutu w Warszawie.

### Zasady projektowe (nienaruszalne)
1. **Fakty tylko z profilu.** Model nigdy nie podaje faktu o pacjencie (tożsamość, adres, kontakty, zadania, leki) bez wywołania narzędzia. Każda taka odpowiedź ma cytowanie źródła (`profil → contacts[0]`). Brak danych → „Nie wiem, zadzwońmy do córki Anny”.
2. **Kod wykrywa, LLM interpretuje i działa.** Geofencing, czas, progi to deterministyczny kod. LLM wybiera akcję **z zamkniętej listy** (whitelist), kod waliduje i wykonuje.
3. **Każdy zapis wymaga potwierdzenia** (odczyt na głos: „Zapisuję: jutro 11:00, apteka, Puławska. Zgadza się?”).
4. **Godność i samodzielność.** Pacjent nie jest „upośledzony”. Może sam dodawać zadania i zmieniać plan. Bez testowania pamięci, bez „przecież mówiłem”, krótkie zdania, forma grzecznościowa z profilu.
5. **Cross-platform.** Zero zależności rdzenia od iOS/Androida. Funkcje platformowe tylko jako adaptery.
6. **Prywatność.** Dane nie opuszczają urządzeń (telefon ↔ komputer opiekuna przez LAN). Chmura tylko jako awaryjny `LLMProvider` na syntetycznych danych.

---

## 2. Architektura

```
┌──────────────────────── TELEFON (pacjent) ────────────────────────┐
│ apps/mobile  (React Native + Expo dev build, iOS + Android)        │
│  UI: kafelki Kim jestem / Dokąd idę / Wróć do domu / Zadzwoń       │
│  Czat + TTS (expo-speech) · karta ICE · stała karta zadania        │
│  Geofence + powiadomienia lokalne (expo-location, expo-notif.)     │
│  LLM: llama.rn + Bielik GGUF  (LLMProvider "local")                │
│  Storage: SQLite / plik JSON (profil, zadania, dziennik)           │
└───────────────▲───────────────────────────────────────────────────┘
                │ synchronizacja po LAN (HTTP), parowanie QR
┌───────────────┴──────────── MAC (opiekun / integracja) ───────────┐
│ apps/agent  (Node, ACP po stdio → JetBrains Air) + Ollama          │
│ apps/panel  (web, Lovable/Vite) — jednorazowa konfiguracja profilu │
│ sync server (w apps/agent, osobny tryb `--serve`)                  │
└────────────────────────────────────────────────────────────────────┘
          wszystkie trzy używają:  packages/core  (wspólny kontrakt)
```

### Monorepo (npm workspaces, TypeScript)
```
/
├─ CLAUDE.md                 instrukcje dla agentów AI (czytać zawsze)
├─ docs/SPEC.md              ten plik
├─ docs/PROMPTS.md           prompty startowe dla obu osób
├─ docs/DATASET.md           opis zbiorów danych (wymóg regulaminu)
├─ data/profiles/*.json      syntetyczne profile pacjentów
├─ data/guidelines/*.md      wytyczne komunikacji z osobą z demencją (RAG)
├─ packages/core/            KONTRAKT: typy, schematy, narzędzia, logika
│   └─ src/
│      ├─ brand.ts
│      ├─ schema/            profil, zadania, zdarzenia (zod)
│      ├─ tools/             definicje narzędzi read-only (get_identity…)
│      ├─ actions/           whitelist akcji + walidacja
│      ├─ triggers/          wyzwalacze alarmów (czyste funkcje)
│      ├─ escalation/        drabina eskalacji (maszyna stanów)
│      ├─ agent/             pętla agenta: prompt → tool calls → akcje
│      ├─ llm/               interfejs LLMProvider (bez implementacji natywnych)
│      ├─ prompts/           system prompty (PL)
│      ├─ geo/               odległości, geofence, kierunek
│      └─ log/               czarna skrzynka (typy zdarzeń audytu)
├─ apps/mobile/              Expo
├─ apps/agent/               ACP + Ollama/Gemini provider + sync server
└─ apps/panel/               panel opiekuna (web)
```

**Reguła:** cała logika biznesowa w `packages/core` jako czyste, testowalne funkcje bez zależności od RN/Node. Aplikacje to cienkie powłoki: UI, I/O, adaptery platformowe, implementacje `LLMProvider`.

---

## 3. Model danych — profil (`packages/core/src/schema`)

Definiowany w **zod**, eksportuje typy TS i JSON Schema.

```ts
Profile {
  version: number                 // inkrementowany przy każdej zmianie (sync)
  updatedAt: string               // ISO
  identity: {
    firstName, lastName, preferredAddress // "Panie Janie"
    birthDate, photoUri?, shortBio        // bio "dla siebie", 2–4 zdania
  }
  contacts: Contact[]             // kolejność = kolejność dzwonienia
    Contact { id, name, relation /*"córka"*/, phone, photoUri?, notes? }
  places: Place[]
    Place { id, name, kind: home|clinic|shop|friend|church|park|other,
            address, lat, lng, radiusM, description /*"zielony szyld"*/ }
  routines: Routine[]             // stałe nawyki
    Routine { id, title, placeId?, daysOfWeek: number[], time: "HH:MM",
              durationMin?, notes? }
  tasks: Task[]                   // jednorazowe
    Task { id, title, placeId?, address?, lat?, lng?, dueAt /*ISO*/,
           durationMin?, source: caregiver|patient, status: planned|active|done|cancelled,
           why? /*"kontrola ciśnienia u dr Nowak"*/, createdAt }
  medical: { medications: {name,dose,schedule}[], allergies: string[],
             conditions: string[], bloodType? }   // tylko karta ICE
  preferences: { tone: "ciepły"|"rzeczowy", fontScale: number,
                 morningCheckInTime: "HH:MM", nightStart: "HH:MM", nightEnd: "HH:MM",
                 thresholds: Thresholds }
  thresholds: { unknownPlaceMin: 15, movingAwayMin: 10, lateMin: 30, snoozeMin: 30 }
}
```

**Uprawnienia:** opiekun edytuje wszystko. Pacjent tworzy, zamyka i anuluje tylko zadania z `source: patient` oraz zatwierdza objazdy. Synchronizacja: profil = źródło u opiekuna; telefon wysyła **zdarzenia** (event log) i własne zadania; łączenie po `id` + `updatedAt`.

**Dziennik zdarzeń (czarna skrzynka):** `Event { id, ts, type, payload }`, typy m.in.: `trigger_fired`, `prompt_shown`, `patient_answer`, `llm_call` (provider, model, czas, tokeny), `tool_call`, `action_proposed`, `action_confirmed`, `action_rejected`, `escalation_level`, `location_sample`, `sync`. Tylko dopisywanie (append-only), lokalnie.

Syntetyczny profil startowy: `data/profiles/jan-kowalski.json` (Warszawa: dom na Mokotowie, przychodnia, apteka, targ, koleżanka Ewa, córka Anna, syn Piotr; 3 nawyki, 3 zadania).

---

## 4. Narzędzia (read-only) i akcje (whitelist)

### Narzędzia — LLM może wołać swobodnie, nic nie zmieniają
| Narzędzie | Zwraca |
|---|---|
| `get_identity()` | identity + źródło |
| `get_contacts()` | lista kontaktów w kolejności |
| `get_today_plan(date?)` | zadania + nawyki na dzień, posortowane |
| `get_current_context()` | teraz: czas, lokalizacja, najbliższe znane miejsce, aktywne zadanie, odległość/kierunek do celu i do domu |
| `get_place(id or query)` | miejsce z opisem |
| `get_route_home()` | odległość, kierunek (N/NE…), adres domu, opis domu |
| `search_guidelines(query)` | fragmenty wytycznych komunikacji (RAG) |

Każdy wynik narzędzia niesie `source: "profile.contacts[0]"` itp. Odpowiedź modelu z faktem bez źródła = błąd (walidator w core odrzuca/poprawia).

### Akcje — LLM tylko PROPONUJE, kod waliduje, użytkownik potwierdza tam, gdzie zaznaczono
| Akcja | Potwierdzenie | Efekt |
|---|---|---|
| `create_task({title, dueAt, placeId?/address?, why?})` | **tak** (odczyt na głos) | nowe zadanie `source: patient` |
| `update_task_status({taskId, status})` | tak | done/cancelled |
| `add_detour({placeId? / address, until?})` | tak, jeśli miejsce nieznane | tymczasowy cel, geofence przestawiony |
| `snooze_monitoring({minutes})` | nie | wycisza wyzwalacze |
| `escalate({level, reason})` | nie | patrz §6 |
| `show_ice_card()` | nie | pełnoekranowa karta ICE |
| `call_contact({contactId})` | tak | wybiera numer / SMS |
| `speak({text})` | nie | TTS |

Wyjście LLM jest **wymuszone schematem JSON** (llama.rn i Ollama wspierają JSON schema / GBNF). Format odpowiedzi agenta:
```json
{ "say": "krótka odpowiedź po polsku", "citations": ["profile.tasks[t2]"],
  "actions": [ { "type": "add_detour", "args": { ... } } ] }
```

---

## 5. Role LLM (inteligencja, nie tylko czat)
1. **Planista poranka**: wolny tekst → plan dnia (zadania, kolejność, geofence'y), odczyt do potwierdzenia.
2. **Interpreter odpowiedzi**: klasyfikacja odpowiedzi na alarm: `remembers | forgot | confused | changed_plan | no_answer` → następny krok drabiny.
3. **Przypominacz kontekstowy**: „po co tu jestem?” → zadanie + nawyk + miejsce w 1–3 zdaniach.
4. **Kronikarz**: wieczorne streszczenie dnia do dziennika dla opiekuna.

**Fallback bez modelu:** kafelki Kim jestem / Dokąd idę / Wróć do domu / Zadzwoń działają z szablonów, bez LLM (model może się ładować albo zawieść).

---

## 6. Wyzwalacze i eskalacja

### Wyzwalacze (czyste funkcje w `core/triggers`, progi z `preferences.thresholds`)
- **T1 nieznane miejsce:** poza wszystkimi `places` > `unknownPlaceMin` i brak aktywnego zadania/objazdu.
- **T2 oddalanie się:** aktywne zadanie, a odległość do celu rośnie od `movingAwayMin`.
- **T3 spóźnienie:** `dueAt + lateMin` minęło, pacjenta nie ma w promieniu celu.
- **T4 noc:** wyjście z geofence domu w godzinach `nightStart–nightEnd`.
- **T5 poranny check-in:** codziennie o `morningCheckInTime`. Najpierw pokazuje zaplanowane zadania i nawyki, potem pyta „Co Pan dziś planuje?”. Brak reakcji → jedno ponowienie po 60 min, potem cisza.
- Po odpowiedzi `remembers`/`changed_plan` → `snooze` na `snoozeMin`.

### Drabina eskalacji (maszyna stanów w `core/escalation`)
- **L0** cisza / monitoring
- **L1** pytanie: „Czy pamięta Pan, dokąd Pan idzie?” (powiadomienie + TTS po otwarciu)
- **L2** przypomnienie celu + kierunek/odległość + opis miejsca; propozycja „Wróć do domu”
- **L3** kontakt z opiekunem: połączenie lub SMS (jeśli sieć działa), w przeciwnym razie zdarzenie w kolejce do wysłania
- **L4** karta ICE pełnoekranowa + głośny komunikat dla przechodnia

Przejścia: brak odpowiedzi w X min → poziom wyżej; `forgot` → L2; `confused` lub dalsze oddalanie się na L2 → L3; brak sieci na L3 → L4. Każde przejście trafia do dziennika.

### iOS / Android
LLM nie działa w tle. Tło = geofence regionów + zaplanowane powiadomienia lokalne. Dotknięcie powiadomienia → aplikacja na pierwszym planie → model ładowany od razu przy starcie aplikacji. Android: usługa foreground z **stałym powiadomieniem** (= „stała karta bieżącego zadania”). iOS: to samo przez powiadomienia, Live Activity jako opcjonalny adapter.

---

## 7. LLM

### Interfejs (`core/llm`)
```ts
interface LLMProvider {
  id: "local" | "ollama-lan" | "gemini";
  ready(): Promise<boolean>;
  chat(req: { messages, tools?, jsonSchema?, temperature?, maxTokens? })
    : Promise<{ text, toolCalls?, usage, latencyMs }>;
}
```
Wybór w konfiguracji (`KOTWICA_LLM=local|ollama-lan|gemini`). Kolejność awaryjna: local → ollama-lan → gemini.

### Modele
| Gdzie | Model | Uwagi |
|---|---|---|
| iPhone 15 Pro (8 GB) | **Bielik-4.5B-v3.0-Instruct** GGUF Q4_K_M | główny |
| iPhone 13 mini (4 GB) | **Bielik-1.5B-v3.0-Instruct** GGUF Q4/Q8 | słabszy sprzęt |
| Mac (Ollama) | ten sam Bielik 4.5B | ACP + testy promptów |
| plan B | Qwen3 4B GGUF | gdyby Bielik źle trzymał format |
| awaryjny | Gemini API | tylko syntetyczne dane; wspomnieć na prezentacji |

Model pobierany przy pierwszym uruchomieniu (setup z internetem) do katalogu dokumentów aplikacji; potem offline. Pliki `*.gguf` w `.gitignore`.

**Prompt systemowy** (PL): rola, zasady z §1, format JSON z §4, forma zwracania się z profilu, max 2–3 krótkie zdania, nigdy nie zgadywać faktów, nie testować pamięci. Fragmenty wytycznych z RAG doklejane do kontekstu.

**RAG:** `data/guidelines/*.md` (kilka stron zasad komunikacji z osobą z demencją, ze źródłami). Na MVP: proste wyszukiwanie słów kluczowych / BM25 w core, bez embeddingów. Cytowanie pliku i sekcji.

---

## 8. ACP (JetBrains Air) — „ma działać, nie musi być rozbudowane”
- `apps/agent`: proces Node, ACP po stdio, oficjalne SDK TS (sprawdzić aktualną nazwę paczki na npm: `@agentclientprotocol/sdk`, dawniej `@zed-industries/agent-client-protocol`).
- Używa `packages/core` (te same narzędzia i pętla agenta) + `OllamaProvider`.
- Operator (opiekun/deweloper) w Air: „Jakie zadania ma pan Jan jutro?”, „Dodaj wizytę u dr Nowak w czwartek 10:00”, „Pokaż dziennik alarmów z dziś”.
- Zapisy do profilu przez `session/request_permission`.
- Konfiguracja `~/.jetbrains/acp.json` (przykład w `apps/agent/acp.example.json`; format zweryfikować w dokumentacji JetBrains AI Assistant / Air).
- Profil czytany z `data/profiles/*.json` lub ze stanu sync servera.

## 9. Panel opiekuna i synchronizacja — „one-time show”
- `apps/panel`: prosty web (Lovable lub Vite + React): formularz profilu, lista miejsc (ręczne lat/lng lub kliknięcie na mapie), zadania, podgląd dziennika zdarzeń, kod QR do parowania.
- Sync server: `apps/agent --serve` (HTTP na LAN): `GET /profile`, `PUT /profile`, `POST /events`, `GET /events`, `POST /tasks`. Parowanie: QR z `http://<ip-maca>:<port>` + token.
- Telefon synchronizuje, gdy jest w tej samej sieci; w terenie działa sam.

---

## 10. Zakres MVP (kolejność = priorytet)
1. `packages/core`: schemat, narzędzia, akcje, wyzwalacze, eskalacja, pętla agenta, testy
2. Mobile: kafelki + czat z lokalnym LLM i narzędziami + TTS + potwierdzenia
3. Mobile: geofence + powiadomienia + poranny check-in + wyzwalacze T1–T5
4. Mobile: karta ICE + kierunek/odległość do domu + stała karta zadania
5. Panel + sync po LAN
6. ACP + `acp.json`
7. `docs/DATASET.md`, README, prezentacja

**Stretch:** Whisper (STT offline), mapa offline (MapLibre + paczki OSM), Live Activity (iOS), przycisk Czynności / widżety, analiza nawyków z historii lokalizacji.

**Poza zakresem:** wielu podopiecznych, konta użytkowników, chmura.

---

## 11. Zbiory danych (do `docs/DATASET.md`)
1. **Syntetyczne profile pacjentów** (`data/profiles/`), wygenerowane, fikcyjne osoby i adresy w Warszawie.
2. **OpenStreetMap** (Warszawa): współrzędne miejsc, opcjonalnie mapa offline. Licencja ODbL.
3. **Wytyczne komunikacji z osobą z demencją** (`data/guidelines/`): streszczenia własnymi słowami z publicznych źródeł (np. Alzheimer's Association, NHS, polskie stowarzyszenia alzheimerowskie), z linkami.
4. **Trasy GPX** do symulacji (`data/gpx/`): scenariusze demo.

---

## 12. Workflow zespołu (concurrent)
- 2 osoby, każda z własnym agentem AI. **Własność katalogów:**
  - **Osoba A — Mobile:** `apps/mobile/**`
  - **Osoba B — Core/Desktop:** `packages/core/**`, `apps/agent/**`, `apps/panel/**`, `docs/**`, `data/**`
- **Kontrakt najpierw:** typy i sygnatury w `packages/core` powstają przy inicie. A buduje na stubach i interfejsach, B dostarcza implementacje. Zmiana kontraktu (typów publicznych core) = mały osobny PR, od razu merge, info dla drugiej osoby.
- Branche: `feat/<obszar>-<rzecz>` (np. `feat/mobile-llm`, `feat/core-escalation`). Małe, częste PR-y do `main`. Przed push: `git fetch && git rebase origin/main`, `npm run typecheck`, `npm test`.
- `main` zawsze musi się budować.

## 13. Harmonogram
| Czas | A (Mobile) | B (Core/Desktop) |
|---|---|---|
| 16:45–17:15 | **INIT** (prompt 0) — jedna osoba; druga czyta SPEC | |
| 17:15–19:00 | llama.rn + Bielik 1.5B w symulatorze i na 15 Pro | ACP szkielet działa w Air; core: narzędzia |
| **19:00** | 🚦 **Checkpoint 1**: model odpowiada? Nie → `ollama-lan`, a jeśli to też nie → `gemini` | |
| 19:00–23:00 | kafelki, czat, TTS, potwierdzenia | core: akcje, eskalacja, wyzwalacze, pętla agenta, testy, dziennik |
| 23:00–03:00 | geofence, powiadomienia, check-in | Ollama/Gemini provider, RAG, sync server, panel |
| 03:00–07:00 | sen na zmianę | sen na zmianę |
| 07:00–09:00 | karta ICE, stała karta zadania | DATASET.md, README, GPX |
| **09:00** | 🧊 **Zamrożenie funkcji** | |
| 09:00–11:45 | **Razem:** demo GPX w symulatorze, film z 15 Pro w trybie samolotowym, prezentacja, wysyłka | |

## 14. Demo (szkic)
1. Blackout w Warszawie: brak sieci (tryb samolotowy).
2. Rano check-in: pan Jan mówi „idę do lekarza, potem do Ewy”.
3. Trasa GPX: skręca w złą stronę → T2 → „Czy pamięta Pan, dokąd Pan idzie?” → „Nie” → L2 przypomnienie z opisem przychodni.
4. Wariant: „Idę najpierw do Ewy” → objazd zaakceptowany, monitoring przestawiony.
5. Wariant: brak odpowiedzi → L4 karta ICE.
6. JetBrains Air: opiekun pyta o dzień pana Jana, widzi dziennik czarnej skrzynki.
7. Slajd: działa na 13 mini (1.5B), dane nie opuszczają urządzeń.
