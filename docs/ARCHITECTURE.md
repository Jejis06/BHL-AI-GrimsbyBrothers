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

## 0. Tryb kryzysowy: 6 agentów, 2 urządzenia (pivot 6.12)

| Agent | Urządzenie | Wejście → wyjście | Model? |
|---|---|---|---|
| Strażnik | telefon | GPS + czas + profil → alarm i poziom drabiny L0–L4 | nie (strażnik może przyjąć propozycję modelu) |
| Tłumacz | telefon | wypowiedź pacjenta → intencja → 2–4 przyciski | polski embedding `mmlw-e5-small` (k-NN) |
| Nawigator | telefon | pozycja + cel → trasa ulicami (A* na OSM) i polecenia | nie |
| Łącznik | telefon | intencja + zasięg + zgody → kogo powiadomić, treść SMS | nie |
| Tropiciel | laptop | profil + historia + ostatnia pozycja → ranking miejsc | Bielik pisze brief z rankingu |
| Kronikarz | laptop | profil + dziennik → raport dla policji, podsumowanie, plan | Bielik + szablony |

Przepływ w blackoucie:
1. Strażnik wykrywa złą trasę i pyta pacjenta.
2. Tłumacz zamienia odpowiedź na przyciski.
3. Gdy jest zasięg, Łącznik daje telefon albo SMS jednym dotknięciem.
4. Bez zasięgu Nawigator prowadzi ulicami do domu albo do zatwierdzonego znanego miejsca.
5. Opiekunka na laptopie (na baterii, stan z ostatniej synchronizacji w domowym Wi-Fi) pyta Tropiciela „gdzie może być tata?” i drukuje raport Kronikarza dla policji.

Decyzje: [ADR 0003](adr/0003-model-decyzyjny-embedding.md) (embedding), [0004](adr/0004-nawigacja-osm-offline.md) (OSM offline), [0005](adr/0005-sync-tylko-lan.md) (sync w LAN), [0006](adr/0006-tropiciel-kod-liczy.md) (Tropiciel).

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

**Strażnik decyzji (`core/decision`, szczegóły w [DECISION.md](DECISION.md)).** Gdy model jest dostępny, może zaproponować lepszy krok drabiny (`requestDecision`). Czysta funkcja `guardDecision` przyjmuje go albo odrzuca w granicach wyznaczonych przez kod: minimalna pewność, oznaki niepokoju nie pozwalają zejść poniżej L3, cytowania muszą pasować do faktów. Bazą zawsze jest `nextEscalation`. Timeout, zły JSON albo aplikacja w tle dają wynik identyczny z bazą.

**Dlaczego:** alarm nie może zależeć od tego, czy model się załadował. Deterministyczny kod da się przetestować i wytłumaczyć.

## 4. Offline-first

- Główny model działa na telefonie (llama.rn + Bielik GGUF). Profil, zadania i dziennik są lokalne.
- `LLMProvider` ma implementacje lokalne: `local` (llama.rn na telefonie) i `ollama-lan` (Ollama na laptopie, czysty `fetch` w core). Ten sam kod działa na telefonie i w Node.
- Synchronizacja z komputerem opiekuna jest opcjonalna (LAN, token z kodu QR). Profil opiekuna wygrywa, a zadania pacjenta i zdarzenia są dopisywane po `id`. W terenie telefon działa sam.
- Żadnych usług chmurowych. Pierwsza wersja miała Gemini jako awaryjny provider; usunęliśmy go ([ADR 0001](adr/0001-wszystko-lokalnie.md)).

## 5. Cross-platform i cienkie powłoki

- `packages/core` nie importuje niczego z React Native, Expo ani `node:*` (wymuszone przez `tsconfig` bez typów DOM/Node). Działa w Hermesie, w Node i w przeglądarce.
- Aplikacje to powłoki: `apps/mobile` (UI, adaptery platformowe, llama.rn), `apps/agent` (ACP po stdio, sync server, pliki), `apps/panel` (formularz profilu). Ta sama pętla `runAgentTurn` obsługuje telefon i JetBrains Air.

## 6. Modele bez natywnych tool calls

Bielik w Ollamie nie obsługuje `tools` (Ollama zwraca „does not support tools”). `runAgentTurn` ma wtedy tryb **prefetch**: kod sam wywołuje narzędzia read-only (tożsamość, kontakty, plan dnia, kontekst, droga do domu, miejsce pasujące do pytania) i wkleja wyniki razem z polami `source`. Model tylko układa odpowiedź i proponuje akcje. Zasada „fakty tylko z narzędzi” obowiązuje w obu trybach.

## 7. Mały model wymaga zabezpieczeń w kodzie

Wnioski z ewaluacji na Bieliku 4.5B ([eval.md](eval.md), wynik z 7/13 do 13/13):
- **Bramka intencji:** w rozmowie akcja przechodzi tylko, gdy użytkownik o nią prosi („dodaj”, „odwołaj”, „zadzwoń”). Bielik dopisywał akcje do pytań informacyjnych.
- **Opis sytuacji na końcu promptu** (aktywne zadanie, cel, odległość do domu), liczony deterministycznie. Fakty giną w długich wynikach narzędzi.
- **Przykłady w prompcie tylko z placeholderami**, bo model kopiował przykładowe fakty.
- **Krytyczne ścieżki mają deterministyczne zabezpieczenia:** „nie pamiętam” i zagubienie rozpoznawane ze słów pacjenta, zmiana planu → `add_detour`, plan poranka z godzin i miejsc w tekście, odpowiedź przy `forgot`/`confused` z szablonu z faktów profilu.

## 8. Czarna skrzynka

Każde wywołanie modelu (provider, model, czas, tokeny), narzędzia, propozycja / potwierdzenie / odrzucenie akcji, alarm i zmiana poziomu eskalacji to zdarzenie w dzienniku tylko do dopisywania. Opiekun widzi je w panelu i w JetBrains Air (narzędzie `get_event_log`).
