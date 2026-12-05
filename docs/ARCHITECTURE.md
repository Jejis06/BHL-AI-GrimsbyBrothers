# Architektura i decyzje projektowe

Skrót: **kod wykrywa, LLM interpretuje, użytkownik zatwierdza.** Model językowy jest lokalny, zna fakty wyłącznie z narzędzi i może tylko *proponować* akcje z zamkniętej listy. Wszystko, co dotyczy bezpieczeństwa, to deterministyczne, przetestowane funkcje w `packages/core`.

```mermaid
flowchart LR
  subgraph Telefon["Telefon pacjenta (apps/mobile, Expo)"]
    UI[Kafelki · czat · TTS · karta ICE]
    GEO[Geofence + powiadomienia]
    LLM1[llama.rn + Bielik GGUF]
    DB[(profil + dziennik)]
  end
  subgraph Core["@kotwica/core (czyste TS)"]
    T[triggers T1–T5] --> E[escalation L0–L4]
    A[runAgentTurn] --> V[validateAction / applyAction]
    TOOLS[narzędzia read-only + RAG]
    A --> TOOLS
  end
  subgraph Mac["Mac opiekuna (apps/agent, apps/panel)"]
    ACP[agent ACP · JetBrains Air]
    SYNC[sync server LAN]
    PANEL[panel opiekuna]
    OLL[Ollama + Bielik 4.5B]
  end
  GEO --> T
  UI --> A
  A --> LLM1
  ACP --> A
  A -. ollama-lan .-> OLL
  DB <-- HTTP + token --> SYNC
  PANEL --> SYNC
```

## 1. Fakty tylko z profilu, zawsze ze źródłem

- Prompt systemowy celowo **nie zawiera faktów o pacjencie** (poza formą zwracania się i tonem). Model musi wywołać narzędzie (`get_identity`, `get_today_plan`, …), a każdy wynik narzędzia ma pole `source`, np. `profile.contacts[anna]`.
- `runAgentTurn` porządkuje cytowania: zostawia tylko te, które wskazują na istniejące elementy profilu, i dokłada źródła elementów profilu wymienionych w odpowiedzi (`inferCitations`). Odpowiedź z faktem bez źródła nie przechodzi niezauważona.
- Brak danych → szablon „Nie wiem tego na pewno. Możemy zadzwonić do: Anna Kowalska (córka)”. Ta sama ścieżka obsługuje zepsuty JSON z modelu (jedna ponowna próba ze schematem, potem szablon).
- Leki i alergie są tylko na karcie ICE — żadne narzędzie agenta ich nie zwraca, więc model nie może o nich „opowiadać”.

**Dlaczego:** mały model (1,5–4,5 B) halucynuje. W domenie pamięci zmyślony adres albo nieistniejąca wizyta to realne zagrożenie. Narzędzia z polem `source` zamieniają „zaufaj modelowi” na „sprawdź, skąd to wiesz”.

## 2. Whitelist akcji i potwierdzenia

- LLM zwraca JSON `{say, citations, actions[]}` wymuszony schematem (Ollama `format`, llama.rn `json_schema`). Akcje to wyłącznie 8 typów z `ACTION_TYPES`.
- `validateAction` sprawdza schemat zod i reguły względem profilu: istnienie `taskId/contactId/placeId`, daty nie w przeszłości, pacjent zmienia tylko zadania z `source: patient`. Każdy tryb agenta ma własną listę dozwolonych akcji (np. kronikarz nie może nic zmienić).
- Zapisy (`create_task`, `update_task_status`, `call_contact`, `add_detour` do nieznanego miejsca) wymagają zgody: na telefonie karta „Zapisuję: … Zgadza się?” czytana na głos, w JetBrains Air `session/request_permission`. Dopiero potem `applyAction` tworzy nowy, niemutowalny profil (`version+1`).

**Dlaczego:** model może się pomylić w dacie albo miejscu. Potwierdzenie na głos jest jednocześnie przypomnieniem dla pacjenta, a kod gwarantuje, że niczego spoza listy nie wykona.

## 3. Kod wykrywa, LLM interpretuje

- Wyzwalacze T1–T5 (`core/triggers`) to czyste funkcje na profilu, czasie i historii lokalizacji. Progi z `preferences.thresholds`. Testy odtwarzają trasy GPX ze scenariuszy demo.
- Drabina eskalacji L0–L4 (`core/escalation`) to maszyna stanów: alarm → pytanie, `forgot` → przypomnienie, `confused` → kontakt z opiekunem, brak sieci na L3 → karta ICE, brak reakcji → poziom wyżej. Każde przejście trafia do dziennika.
- LLM jest potrzebny tylko tam, gdzie trzeba zrozumieć język: klasyfikacja odpowiedzi pacjenta (`interpret_answer`), plan poranka, rozmowa, podsumowanie dnia. Gdy model zawiedzie, interpreter ma heurystykę słów kluczowych, a kafelki działają z szablonów.

**Dlaczego:** alarm nie może zależeć od tego, czy model się załadował. Deterministyczny kod da się przetestować i wytłumaczyć.

## 4. Offline-first

- Główny model działa na telefonie (llama.rn + Bielik GGUF). Profil, zadania i dziennik są lokalne.
- `LLMProvider` ma trzy implementacje i kolejność awaryjną `local → ollama-lan → gemini`. Ollama i Gemini są w core jako czysty `fetch`, więc ten sam kod działa na telefonie i w Node.
- Synchronizacja z komputerem opiekuna jest opcjonalna (LAN, token z kodu QR). Profil opiekuna wygrywa, a zadania pacjenta i zdarzenia są dopisywane po `id`. W terenie telefon działa sam.
- Gemini to tylko awaryjny provider do pracy na danych syntetycznych — mówimy o tym otwarcie na prezentacji.

## 5. Cross-platform i cienkie powłoki

- `packages/core` nie importuje niczego z React Native, Expo ani `node:*` (wymuszone przez `tsconfig` bez typów DOM/Node). Działa w Hermesie, w Node i w przeglądarce.
- Aplikacje to powłoki: `apps/mobile` (UI, adaptery platformowe, llama.rn), `apps/agent` (ACP po stdio, sync server, pliki), `apps/panel` (formularz profilu). Ta sama pętla `runAgentTurn` obsługuje telefon i JetBrains Air.

## 6. Modele bez natywnych tool calls

Bielik w Ollamie nie obsługuje `tools` (Ollama zwraca „does not support tools”). `runAgentTurn` ma wtedy tryb **prefetch**: kod sam wywołuje narzędzia read-only (tożsamość, kontakty, plan dnia, kontekst, droga do domu, miejsce pasujące do pytania) i wkleja wyniki razem z polami `source`. Model tylko układa odpowiedź i proponuje akcje. Zasada „fakty tylko z narzędzi” obowiązuje w obu trybach.

## 7. Czarna skrzynka

Każde wywołanie modelu (provider, model, czas, tokeny), narzędzia, propozycja / potwierdzenie / odrzucenie akcji, alarm i zmiana poziomu eskalacji to zdarzenie w dzienniku tylko do dopisywania. Opiekun widzi je w panelu i w JetBrains Air (narzędzie `get_event_log`).
