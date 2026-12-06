# CLAUDE.md — instrukcje dla agentów AI (Claude Code, Cursor, Antigravity)

Projekt: **Wracamy** (dawniej robocza nazwa „Kotwica”; identyfikatory techniczne `@kotwica/*`, `KOTWICA_*`, bundle id `com.grimsbybrothers.kotwica`, `"app":"kotwica"` w QR i scheme zostają bez zmian), lokalny asystent pamięci dla osób z chorobą Alzheimera. Hackathon, 2 osoby, każda z własnym agentem, praca równoległa na branchach.

**Zanim cokolwiek zrobisz, przeczytaj `docs/SPEC.md`.** To źródło prawdy. Jeśli zadanie jest sprzeczne ze SPEC, zatrzymaj się i zapytaj.

Oryginalna treść zadania hackathonowego (wymagania ACP, kryteria oceny, wymóg opisu zbioru danych) jest w `docs/ZADANIE.pdf`. Sięgaj do niej przy ACP, dokumentacji i decyzjach o zakresie.

## Zasady nienaruszalne
- Fakty o pacjencie tylko z profilu przez narzędzia, zawsze z polem `source`/`citations`. Model nigdy nie zgaduje.
- LLM proponuje akcje wyłącznie z whitelisty (`packages/core/src/actions`). Kod waliduje. Zapisy wymagają potwierdzenia użytkownika.
- Logika biznesowa = czyste funkcje w `packages/core` (bez importów z react-native, expo, node:*). Aplikacje to cienkie powłoki.
- Rdzeń cross-platform. Kod specyficzny dla iOS/Androida tylko jako adapter za interfejsem.
- Teksty dla pacjenta po polsku: krótkie zdania, forma z `preferences`/`identity.preferredAddress`, bez testowania pamięci.
- Nie commituj modeli (`*.gguf`), sekretów (`.env`), kluczy API.

## Własność katalogów (żeby nie było konfliktów)
- **Osoba A — Mobile:** `apps/mobile/**`
- **Osoba B — Core/Desktop:** `packages/core/**`, `apps/agent/**`, `apps/panel/**`, `docs/**`, `data/**`
- Nie edytuj cudzego obszaru. Jeśli potrzebujesz zmiany w `packages/core` jako osoba A: najpierw sprawdź, czy da się obejść lokalnym adapterem. Jeśli nie, zrób **minimalny** osobny PR tylko z tą zmianą (np. nowe pole w typie) i napisz o nim w opisie PR.
- Publiczne API `packages/core` (eksporty z `src/index.ts`) to kontrakt. Zmieniaj addytywnie, nie łam istniejących sygnatur.

## Git workflow
- Branch per feature: `feat/<obszar>-<rzecz>`, np. `feat/mobile-llm`, `feat/core-escalation`, `feat/agent-acp`.
- Małe, częste commity (Conventional Commits: `feat(core): ...`, `fix(mobile): ...`).
- Przed push: `git fetch origin && git rebase origin/main`, potem `npm run typecheck` i `npm test` z roota. Muszą przejść.
- Push brancha i PR do `main` (`gh pr create --fill` jeśli `gh` jest dostępne; w przeciwnym razie podaj użytkownikowi link do utworzenia PR). Po zielonym typecheck/testach można zmergować samodzielnie (squash).
- `main` zawsze musi się budować.

## Komendy (root)
- `npm install`
- `npm run typecheck` — wszystkie workspace'y
- `npm test` — testy (vitest) w `packages/core`
- `npm run mobile` — Expo (dev build); iOS: `npm run ios -w apps/mobile`
- `npm run agent` — agent ACP po stdio
- `npm run agent:serve` — sync server LAN
- `npm run panel` — panel opiekuna

## Konwencje
- TypeScript strict, ESM. Walidacja danych: zod.
- Nazwy w kodzie po angielsku, teksty UI i prompty po polsku.
- Testy: każda funkcja w `core/triggers`, `core/escalation`, `core/actions` ma testy jednostkowe (vitest).
- Każde zdarzenie istotne dla bezpieczeństwa idzie do dziennika czarnej skrzynki (`core/log`).
- Gdy nie wiesz, jak działa zewnętrzna biblioteka (llama.rn, ACP SDK, Expo), sprawdź aktualną dokumentację lub README, zamiast zgadywać API.
