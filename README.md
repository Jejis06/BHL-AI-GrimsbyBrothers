# Kotwica

**Lokalny asystent pamięci dla osób z chorobą Alzheimera**, działający w 100% offline — także podczas kryzysu infrastruktury (blackout, brak sieci, brak chmury).

Aplikacja mobilna z lokalnym LLM (Bielik przez llama.rn) zna pacjenta z ustrukturyzowanego profilu, odpowiada na pytania „kim jestem / po co wyszedłem / dokąd idę / jak wrócić”, sama się odzywa w nietypowych sytuacjach i dobiera reakcję (przypomnienie, eskalacja, karta ICE).

Hackathon BEST Hacking League — zadanie AI „Lokalni agenci: Modele Odporne na Kryzys”.

📄 **Specyfikacja (źródło prawdy): [docs/SPEC.md](docs/SPEC.md)** · instrukcje dla agentów AI: [CLAUDE.md](CLAUDE.md) · zbiory danych: [docs/DATASET.md](docs/DATASET.md)

## Architektura

```
┌──────────── TELEFON (apps/mobile, Expo) ────────────┐      ┌──────── MAC OPIEKUNA ────────┐
│ kafelki · czat · TTS · karta ICE · geofence          │ LAN  │ apps/agent  ACP → JetBrains   │
│ llama.rn + Bielik GGUF (LLMProvider "local")         │◄────►│             Air (stdio)       │
│ profil + dziennik lokalnie                           │ QR + │ apps/agent  --serve (sync)    │
└──────────────────────────┬───────────────────────────┘token │ apps/panel  panel opiekuna    │
                           │                                  │ Ollama + Bielik 4.5B          │
                           ▼                                  └──────────────┬────────────────┘
        packages/core (@kotwica/core, czyste TS, bez RN/Node) ◄──────────────┘
        schema · tools(+RAG) · actions(whitelist) · triggers T1–T5 · escalation L0–L4 · decision guard
        runAgentTurn · LLMProvider (local / ollama-lan / gemini) · sync · log
```

Kod wykrywa (wyzwalacze, eskalacja), LLM interpretuje i proponuje akcje z zamkniętej listy, użytkownik potwierdza zapisy. Fakty o pacjencie tylko z narzędzi, zawsze ze źródłem. Szczegóły i uzasadnienia: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), strażnik decyzji modelu: [docs/DECISION.md](docs/DECISION.md), wyniki na Bieliku (13/13 przypadków, średnio 7,6 s na turę na M4): [docs/eval.md](docs/eval.md).

## Struktura

```
packages/core/     @kotwica/core — typy (zod), narzędzia read-only + RAG (BM25), akcje (whitelist),
                   wyzwalacze T1–T5, eskalacja L0–L4, strażnik decyzji, runAgentTurn, providery LLM, sync, dziennik
apps/mobile/       @kotwica/mobile — Expo (React Native), aplikacja pacjenta
apps/agent/        @kotwica/agent — Node: agent ACP (JetBrains Air) + sync server LAN + eval promptów
apps/panel/        @kotwica/panel — panel opiekuna (Vite + React)
data/profiles/     syntetyczny profil pacjenta
data/guidelines/   wytyczne komunikacji z osobą z demencją (RAG, ze źródłami)
data/gpx/          trasy demo do symulacji lokalizacji
docs/              SPEC, architektura, opis danych, ewaluacja, API synchronizacji
```

## Wymagania

- Node.js ≥ 22.13 (wymóg Expo SDK 58), npm (workspaces)
- iOS: Xcode + symulator (dev build Expo, nie Expo Go)
- Mac opiekuna: [Ollama](https://ollama.com) + `ollama pull SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0`

## Komendy (z roota)

| Komenda | Co robi |
|---|---|
| `npm install` | instaluje wszystkie workspace'y |
| `npm run typecheck` | TypeScript we wszystkich workspace'ach |
| `npm test` | testy vitest w `packages/core` (akcje, wyzwalacze, eskalacja, agent, trasy GPX) |
| `npm run mobile` | Expo dev server (`apps/mobile`) |
| `npm run ios` | build + uruchomienie w symulatorze iOS (`expo run:ios`) |
| `npm run agent` | agent ACP po stdio (JetBrains Air) |
| `npm run agent:serve` | sync server na LAN (port 8787, token w `data/state/token.txt`) |
| `npm run panel` | panel opiekuna (http://127.0.0.1:5173; wymaga `agent:serve`) |
| `npm run acp:smoke -w @kotwica/agent` | test protokołu ACP bez IDE (mock, bez modelu) |
| `npm run eval -w @kotwica/agent` | ewaluacja promptu na Bieliku przez Ollamę → [docs/eval.md](docs/eval.md) |

## Tryby LLM (`LLMProvider`)

| Provider | Gdzie | Uwagi |
|---|---|---|
| `local` | telefon, llama.rn + Bielik GGUF | domyślny, w 100% offline |
| `ollama-lan` | Ollama na Macu (z telefonu przez LAN, w ACP lokalnie) | ten sam Bielik 4.5B; na Macu `OLLAMA_HOST=0.0.0.0` dla telefonu |
| `gemini` | chmura (Google) | **tylko awaryjnie i tylko na danych syntetycznych**; klucz w `GEMINI_API_KEY` / secure storage |
| `mock` | testy | deterministyczne odpowiedzi bez modelu |

Kolejność awaryjna: `local → ollama-lan → gemini`. Bielik w Ollamie nie obsługuje natywnych tool calls, więc agent sam przechodzi w tryb *prefetch* (kod woła narzędzia i wkleja wyniki ze źródłami).

## JetBrains Air (ACP) — krok po kroku

1. `npm install`, uruchomiona Ollama z Bielikiem (patrz wyżej).
2. Dopisz wpis „Kotwica” z [apps/agent/acp.example.json](apps/agent/acp.example.json) do `~/.jetbrains/acp.json` (nie nadpisuj pliku; ścieżki absolutne; `command` = wynik `which node`).
3. Zrestartuj IDE, wybierz agenta **Kotwica** i zapytaj: „Jakie zadania ma pan Jan jutro?”, „Dodaj wizytę u dr Nowak w czwartek 10:00”, „Pokaż dziennik alarmów z dziś”.
4. Zapisy pokazują okno zgody; po „Zapisz” profil dostaje nową wersję, a dziennik zdarzenie `action_confirmed`.

Pełna instrukcja: [apps/agent/README.md](apps/agent/README.md). Synchronizacja telefonu: [docs/sync-api.md](docs/sync-api.md).

## Praca zespołowa

Dwie osoby, każda z własnym agentem AI, branche `feat/<obszar>-<rzecz>`, PR do `main`. Własność katalogów i workflow: [CLAUDE.md](CLAUDE.md), SPEC §12.

## Prywatność

Dane pacjenta nie opuszczają urządzeń (telefon ↔ komputer opiekuna przez LAN). Modele `*.gguf`, `.env` i klucze API nie trafiają do repozytorium.
