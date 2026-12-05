# Kotwica

**Lokalny asystent pamięci dla osób z chorobą Alzheimera**, działający w 100% offline — także podczas kryzysu infrastruktury (blackout, brak sieci, brak chmury).

Aplikacja mobilna z lokalnym LLM (Bielik przez llama.rn) zna pacjenta z ustrukturyzowanego profilu, odpowiada na pytania „kim jestem / po co wyszedłem / dokąd idę / jak wrócić”, sama się odzywa w nietypowych sytuacjach i dobiera reakcję (przypomnienie, eskalacja, karta ICE).

Hackathon BEST Hacking League — zadanie AI „Lokalni agenci: Modele Odporne na Kryzys”.

📄 **Specyfikacja (źródło prawdy): [docs/SPEC.md](docs/SPEC.md)** · instrukcje dla agentów AI: [CLAUDE.md](CLAUDE.md) · zbiory danych: [docs/DATASET.md](docs/DATASET.md)

## Struktura

```
packages/core/     @kotwica/core — KONTRAKT: typy (zod), narzędzia read-only, akcje (whitelist),
                   wyzwalacze, eskalacja, pętla agenta, LLMProvider, prompty, geo, dziennik
apps/mobile/       @kotwica/mobile — Expo (React Native), aplikacja pacjenta
apps/agent/        @kotwica/agent — Node: agent ACP (JetBrains Air) + sync server LAN
apps/panel/        @kotwica/panel — panel opiekuna (placeholder)
data/profiles/     syntetyczne profile pacjentów
docs/              SPEC, prompty, opis danych
```

Zasada: cała logika biznesowa w `packages/core` jako czyste funkcje (bez RN/Node); aplikacje to cienkie powłoki.

## Wymagania

- Node.js ≥ 22.13 (wymóg Expo SDK 58), npm (workspaces)
- iOS: Xcode + symulator (dev build Expo, nie Expo Go — po dodaniu llama.rn)

## Komendy (z roota)

| Komenda | Co robi |
|---|---|
| `npm install` | instaluje wszystkie workspace'y |
| `npm run typecheck` | TypeScript we wszystkich workspace'ach |
| `npm test` | testy vitest w `packages/core` |
| `npm run mobile` | Expo dev server (`apps/mobile`) |
| `npm run ios` | build + uruchomienie w symulatorze iOS (`expo run:ios`) |
| `npm run agent` | agent ACP po stdio |
| `npm run agent:serve` | sync server na LAN |
| `npm run panel` | panel opiekuna |

Zmienne środowiskowe agenta: `KOTWICA_LLM=local|ollama-lan|gemini`, `KOTWICA_PROFILE=<ścieżka do profilu JSON>`.
Agent ACP w JetBrains Air: [apps/agent/README.md](apps/agent/README.md).

## Praca zespołowa

Dwie osoby, każda z własnym agentem AI, branche `feat/<obszar>-<rzecz>`, PR do `main`. Własność katalogów i workflow: [CLAUDE.md](CLAUDE.md), SPEC §12.

## Prywatność

Dane pacjenta nie opuszczają urządzeń (telefon ↔ komputer opiekuna przez LAN). Modele `*.gguf`, `.env` i klucze API nie trafiają do repozytorium.
