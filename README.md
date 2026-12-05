# Kotwica

[![CI](https://github.com/Jejis06/BHL-AI-GrimsbyBrothers/actions/workflows/ci.yml/badge.svg)](https://github.com/Jejis06/BHL-AI-GrimsbyBrothers/actions/workflows/ci.yml)

**Lokalny system wieloagentowy, który w blackoucie pomaga osobie z chorobą Alzheimera wrócić bezpiecznie do domu, a jej opiekunowi ją odnaleźć. Bez internetu i bez chmury.**

Pan Jan, 78 lat, wychodzi do lekarza i w połowie drogi nie wie, po co wyszedł. W tym samym czasie w Warszawie nie ma prądu ani sieci. Pan Jan ma dwa blackouty naraz: w mieście i w głowie.

- **Telefon pacjenta:**
  - sam się odzywa, gdy pan Jan idzie w złą stronę;
  - rozumie odpowiedź („nie wiem, boję się”) i zamienia ją na kilka dużych przycisków;
  - gdy jest jeszcze zasięg, proponuje telefon albo gotowy SMS do bliskich;
  - prowadzi ulicami offline do domu albo do znanego miejsca.
- **Laptop opiekunki:** zna z historii miejsca, w których tata bywa. W blackoucie odpowiada na „gdzie może być tata?” rankingiem ze źródłami, przygotowuje raport dla policji i rozmawia przez lokalny model.

Wszystko przetwarzamy lokalnie, bo to bardzo prywatne dane.

Hackathon BEST Hacking League — zadanie AI „Lokalni agenci: Modele Odporne na Kryzys”.
Dla agentów AI i recenzentów: **[AGENTS.md](AGENTS.md)** (mapa „agent → kod → testy”).

## 6 agentów, 2 urządzenia, 0 chmury

| Agent | Gdzie | Co robi | Silnik | Kod |
|---|---|---|---|---|
| Strażnik | telefon | wykrywa złą trasę, nieznane miejsce, spóźnienie, wyjście w nocy; drabina L0–L4 | kod + strażnik decyzji modelu | [triggers](packages/core/src/triggers) · [escalation](packages/core/src/escalation) · [decision](packages/core/src/decision) |
| Tłumacz | telefon | wypowiedź pacjenta → intencja → 2–4 klikane opcje | polski model embeddingowy (126 MB) + słowa kluczowe | [interpreter](packages/core/src/interpreter) |
| Nawigator | telefon | trasa piesza po ulicach offline, polecenia po polsku | A* na grafie OpenStreetMap | [navigator](packages/core/src/navigator) · [data/osm](data/osm) |
| Łącznik | telefon | kogo powiadomić i gotowy SMS (położenie tylko za zgodą) | kod + stan od Tłumacza | [liaison](packages/core/src/liaison) |
| Tropiciel | laptop | „gdzie może być?”: ranking z planu, nawyków i historii | kod liczy, Bielik pisze | [tracker](packages/core/src/tracker) · [places](packages/core/src/places) |
| Kronikarz | laptop | raport dla policji, podsumowanie dnia, plan na jutro | kod + Bielik | [chronicle](packages/core/src/chronicle) |

```
┌──────── TELEFON PACJENTA (apps/mobile, Expo) ────────┐  domowe  ┌──── LAPTOP OPIEKUNKI ─────────────────┐
│ Strażnik · Tłumacz · Nawigator · Łącznik             │  Wi-Fi   │ Tropiciel · Kronikarz                  │
│ llama.rn: Bielik GGUF + mmlw-e5-small (embedding)    │◄────────►│ apps/panel  mapa, analityka, czat      │
│ graf ulic OSM offline · karta ICE · kolejka SMS      │ QR+token │ apps/agent  sync LAN + ACP (JetBrains) │
└───────────────────────────┬──────────────────────────┘          │ Ollama + Bielik 4.5B                    │
                            ▼                                     └──────────────────┬─────────────────────┘
          packages/core (@kotwica/core) — czyste TypeScript, ten sam kod na obu urządzeniach ◄──┘
```

Zasada: **kod wykrywa, model interpretuje, człowiek zatwierdza.** Fakty o pacjencie pochodzą tylko z narzędzi, zawsze ze źródłem. Uzasadnienie: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), decyzje: [docs/adr](docs/adr).

## Liczby (zmierzone)

| Co | Wynik | Gdzie |
|---|---|---|
| Tłumacz: zrozumienie swobodnych wypowiedzi (57 nowych) | słowa kluczowe 56% → **hybryda z polskim embeddingiem 74% w ~4 ms** (Bielik 4.5B: 79% w ~750 ms) | [eval.md](docs/eval.md) |
| Agent rozmowy na Bieliku 4.5B (13 scenariuszy) | 7/13 → **13/13** po zabezpieczeniach w kodzie | [eval.md](docs/eval.md) |
| Nawigator: trasa dom → przychodnia na prawdziwych ulicach | 1046 m, 6 poleceń, **2 ms** | `osm-routes.test.ts` |
| Model decyzyjny na telefonie | **126 MB** (GGUF Q8_0, zgodność z oryginałem cos 0,9999) | [convert-embedding-model.sh](apps/agent/scripts/convert-embedding-model.sh) |
| Testy | **164** testy vitest + smoke ACP w CI | [CI](.github/workflows/ci.yml) |

## Uruchomienie

Wymagania: Node.js ≥ 22.13, npm. Do części AI na laptopie: [Ollama](https://ollama.com) + `ollama pull SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0`. Do telefonu: Xcode i dev build Expo.

| Komenda | Co robi |
|---|---|
| `npm install` | instaluje wszystkie workspace'y |
| `npm run typecheck` / `npm test` | TypeScript we wszystkich aplikacjach / 164 testy core |
| `npm run agent:serve` | serwer w domowej sieci: synchronizacja z telefonem, analityka, Tropiciel, czat (port 8787) |
| `npm run panel` | panel opiekunki: http://127.0.0.1:5173 (wymaga `agent:serve`) |
| `npm run demo` | demo opiekunki jedną komendą: świeży stan, ustalone „teraz”, panel, rozgrzany Bielik ([docs/DEMO.md](docs/DEMO.md)) |
| `npm run ios` | aplikacja pacjenta w symulatorze iOS |
| `npm run agent` | agent ACP po stdio do JetBrains IDE (opcjonalnie, `apps/agent/README.md`) |
| `npm run eval -w @kotwica/agent` | ewaluacja agenta rozmowy na Bieliku |
| `npx tsx apps/agent/scripts/eval-intents.ts` | ewaluacja Tłumacza (wymaga `llama-server` z modelem embeddingowym) |

Demo z ustalonym „teraz”:

```bash
KOTWICA_NOW=2026-12-06T10:40:00+01:00 npm run agent:serve
```

Przy pierwszym starcie serwer wgrywa 14 dni syntetycznej historii pana Jana (`data/history`).

## Struktura

```
packages/core/   @kotwica/core — agenci, narzędzia ze źródłami, akcje (whitelist), RAG, routing, sync, dziennik
apps/mobile/     aplikacja pacjenta (Expo, llama.rn)
apps/agent/      serwer w LAN + agent ACP + skrypty (historia, ewaluacje, konwersja modelu)
apps/panel/      panel opiekunki (Vite + React)
data/            profil, historia 14 dni, graf ulic OSM, wytyczne (RAG), trasy GPX, zbiór testowy
docs/            ARCHITECTURE, ADR, DATASET, eval, sync-api, SPEC
```

## Prywatność

- Dane pacjenta nie opuszczają domu: telefon synchronizuje się z laptopem tylko w domowym Wi-Fi.
- Żadnych usług chmurowych: modele działają lokalnie, a Gemini usunęliśmy z projektu.
- Położenie trafia w SMS-ie tylko do osób, którym opiekunka dała zgodę.
- Zbiory danych są syntetyczne albo otwarte: [docs/DATASET.md](docs/DATASET.md).
- Modele (`*.gguf`), `.env` i klucze nie trafiają do repozytorium.
