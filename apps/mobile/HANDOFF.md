# HANDOFF — apps/mobile (stan na 2026-12-05, ~19:55)

Kontekst dla agenta (Cursor / Claude Code), który przejmuje pracę nad aplikacją mobilną.
Najpierw przeczytaj `CLAUDE.md` i `docs/SPEC.md`, potem `docs/DECISION.md`.

## Co jest zrobione (wszystko w `main`)

| PR | Zakres |
|---|---|
| #1 A1 | Lokalny LLM: llama.rn 0.13.0-rc.13 + Bielik 1.5B Q8_0 (GGUF), `LocalLlamaProvider`, pobieranie modelu, ekrany Model / Test LLM |
| #7 A2 | Ekran Start (4 kafelki bez LLM), Rozmowa (`runAgentTurn` z core, cytowania, TTS), karty potwierdzeń, Ustawienia (provider local/ollama-lan/gemini), lokalny storage |
| #9 | Model decyzyjny w drabinie: `nextEscalation` → `requestDecision` → `guardDecision`, `AlarmPanel`, ekran testowy decyzji |
| #12 | Odrzucanie odbitych/pustych odpowiedzi małego modelu, krótszy prompt dla modelu lokalnego |
| #13 A3 | Monitoring lokalizacji (tło + geofence), wyzwalacze T1–T5, lokalne powiadomienia, poranny check-in, symulacja DEV (punkty + trasy GPX z zegarem GPX) |

Do zrobienia: **A4** (pełnoekranowa karta ICE + odczyt dla przechodnia, kompas „Wróć do domu”, kolejka SMS offline, stała karta zadania, przegląd UX), potem **sync** z panelem (`docs/sync-api.md`, B4 jest w main), opcjonalnie wykrywanie sieci (dziś przełączane ręcznie w ekranie testowym).

## Mapa kodu `apps/mobile/src`

- `llm/` — `LocalLlamaProvider.ts` (llama.rn), `llmService.ts` (singleton, status, fallback Mock), `models.ts` (katalog GGUF + URL-e), `modelStore.ts` (pobieranie do Documents/models), `chatProvider.ts` (wybór providera + kolejność awaryjna), `quality.ts` (isEcho / isContentless, opcje krótkiego promptu)
- `store/appStore.ts` — profil, dziennik (append-only), ustawienia w `Documents/state/*.json`; klucz Gemini w SecureStore
- `patient/` — `templates.ts` (kafelki bez LLM + etykiety cytowań, `currentContext()`), `actions.ts` (`executeAction` = applyAction z core + tel:/TTS), `components.tsx` (BigButton, ConfirmCard), `style.ts`
- `decision/` — `escalationService.ts` (stan drabiny, kolejka wejść, timer 30 s, filtr pustych/odbitych `say`), `AlarmPanel.tsx` (render `EscalationEffect`)
- `monitoring/` — `monitoringService.ts` (TaskManager: lokalizacja/geofence, `evaluateNow`, `pickActiveTaskId`, check-in), `notifications.ts`, `locationStore.ts`, `simulation.ts` + `routes.generated.ts` (z `scripts/gen-routes.mjs`), `MorningCheckIn.tsx`
- `screens/` — Home, Chat, Settings (+ Model, Test LLM, DecisionTest, Monitoring)
- `clock.ts` — jedyne źródło „teraz” (w symulacji GPX = czas z GPX). Używaj `nowIso()` zamiast `new Date()`.
- `index.ts` importuje `monitoringService` PRZED `registerRootComponent` (definicje zadań w tle).

## Uruchomienie

```bash
npm install            # z roota
npm run ios            # = expo run:ios w apps/mobile (prebuild + pods + build + Metro)
```
- Po zmianach w `app.json` / nowych modułach natywnych: `npx expo prebuild -p ios` i ponowny build. `ios/` jest generowany, nie commitować.
- Model w symulatorze: zakładka Ustawienia → Model w telefonie → Pobierz (1,7 GB). Albo skopiuj GGUF do `$(xcrun simctl get_app_container booted com.grimsbybrothers.kotwica data)/Documents/models/` (rozmiar musi się zgadzać co do bajta).
- Lokalizacja w symulatorze: `xcrun simctl privacy booted grant location-always com.grimsbybrothers.kotwica`, `xcrun simctl location booted set 52.19795,21.01215` (dom).
- Ollama na Macu (szybkie testy rozmowy z symulatora): Ustawienia → „Komputer w domu”, URL `http://localhost:11434`, model `SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0`.

## Pułapki (sprawdzone, nie odkrywaj od nowa)

- **json_schema + jinja:** szablon czatu z GGUF Bielika rzuca gołe `std::exception`, gdy llama.cpp dokleja schemat w ścieżce jinja. `LocalLlamaProvider` przy `jsonSchema` bez narzędzi używa `jinja: false` (ChatML + gramatyka). Nie zmieniaj tego bez testu.
- **Symulator = CPU (brak Metala):** prefill ~34 tok/s, więc rozmowa przez model lokalny ~80–100 s (prompt ~2,8 tys. tokenów), decyzja 8–25 s. Więcej wątków nie pomaga. Q4_K na CPU Apple Silicon = SIGILL → w symulatorze tylko Q8_0.
- **Bielik 1.5B jest za słaby na obecne prompty:** odbija pytania, w decyzjach kopiuje `"say":"..."` ze wzoru w `buildDecisionPrompt`. Aplikacja to filtruje (szablon zamiast odpowiedzi). Na demo: Ollama 4.5B albo 4.5B Q4_K_M na iPhonie 15 Pro.
- **„Context is busy”:** rozmowa i decyzja naraz na tym samym kontekście llama.rn → `requestDecision` zwraca null → baza. Bezpieczne.
- **Fast refresh w trakcie liczenia llama.rn** może dać „TurboModuleManager: Timed out” → restart aplikacji. Nie edytuj kodu podczas testu z modelem. Tylko DEV.
- Stare `setInterval` po fast refresh: timery trzymane na `globalThis` (`__kotwicaEscalationTicker`, `__kotwicaMinute`).
- Core uznaje zadanie za aktywne tylko z `activeTaskId` / `status: "active"` — dlatego `pickActiveTaskId` w mobile.
- Powiadomienia tylko lokalne (`enableRemoteNotifications: false`) — działa z darmowym Apple ID.
- Wpisywanie polskich znaków w symulatorze przez narzędzia automatyzacji nie działa (paste) — testuj ASCII.

## Do przekazania osobie B (core)

1. `buildDecisionPrompt`: zamienić `"say":"..."` / `"reason":"..."` na opis lub realny przykład.
2. `guardDecision`: odrzucać `say` bez treści albo równe `answerText`.
3. Prefetch w `runAgentTurn`: bez sekcji NARZĘDZIA, dane jako zwięzły tekst zamiast JSON, jedna wiadomość system (dla 1.5B na 13 mini).
4. Forma grzecznościowa: modele czasem piszą na „ty” („masz”, „w Twoim planie”).

## Nieprzetestowane

Fizyczny iPhone (Metal, czasy, RAM), Android (stała karta „Teraz: …”), trasy `noc` i `objazd-do-ewy`, otwieranie aplikacji tapnięciem powiadomienia z ekranu blokady.
