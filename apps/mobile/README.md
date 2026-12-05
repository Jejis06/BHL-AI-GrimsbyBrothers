# apps/mobile — Kotwica (Expo, iOS + Android)

Aplikacja pacjenta. Lokalny LLM przez **llama.rn** (wymaga New Architecture i **development build** — nie działa w Expo Go).

## Lokalny LLM (A1)

- `src/llm/models.ts` — katalog modeli GGUF (jedyne miejsce z URL-ami). Domyślnie **Bielik 1.5B v3.0 Q8_0** (speakleash, 1,7 GB).
- `src/llm/LocalLlamaProvider.ts` — `LLMProvider` z `@kotwica/core` (id `"local"`): messages, `jsonSchema` → `response_format` (GBNF), `tools` (jinja), `usage`, `latencyMs`, Metal (`n_gpu_layers: 99`).
- `src/llm/llmService.ts` — singleton: model ładowany przy starcie aplikacji, status w UI (`useLlmStatus`), `getActiveProvider()` zwraca model lokalny albo `MockProvider` (fallback).
- `src/llm/modelStore.ts` — pobieranie do `<Documents>/models/` (expo-file-system), wybór modelu.
- Ekrany: **Model** (pobieranie z paskiem postępu, wybór, usuwanie) i **Test LLM** (odpowiedź + czas + tok/s, przełącznik wymuszający `AgentResponse` JSON schema z core).

Ograniczenia z README llama.rn:
- Symulator iOS nie ma Metala → model liczy na CPU (wolno). Na Apple Silicon kwantyzacja **Q4_K** na CPU wywraca się (SIGILL), dlatego w symulatorze tylko **Q8_0**.
- Przy `tools` llama.cpp nie łączy gramatyki narzędzi z `json_schema` — provider wtedy pomija schemat (finalną odpowiedź pętla agenta prosi osobno, ze schematem).

## Uruchomienie w symulatorze

Wymaga pełnego Xcode (nie samych Command Line Tools):

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
npm run ios          # z roota = expo run:ios (prebuild + pod install + build + Metro)
```

W aplikacji: zakładka **Model** → „Pobierz” (Bielik 1.5B Q8_0) → po pobraniu ładuje się sam → zakładka **Test LLM**.

## Fizyczny iPhone z darmowym Apple ID

1. Xcode → Settings → Accounts → „+” → Apple ID. Pojawi się zespół **„<Imię> (Personal Team)”**.
2. iPhone: kabel USB (lub ta sama sieć Wi-Fi po pierwszym sparowaniu), „Zaufaj temu komputerowi”.
   Włącz **Ustawienia → Prywatność i ochrona → Tryb dewelopera** (restart telefonu).
3. `npx expo prebuild -p ios` w `apps/mobile`, potem `open ios/Kotwica.xcworkspace`.
4. Target **Kotwica → Signing & Capabilities**: zaznacz *Automatically manage signing*, **Team = Personal Team**.
   Jeśli Xcode zgłosi zajęty Bundle Identifier, zmień `ios.bundleIdentifier` w `app.json` na unikalny (np. `com.<twoj-login>.kotwica`) i powtórz prebuild.
5. Wybierz iPhone jako cel i **Run** (⌘R) — albo z terminala: `npx expo run:ios --device`.
6. Przy pierwszym uruchomieniu: iPhone → **Ustawienia → Ogólne → VPN i urządzenia → Twoje Apple ID → Ufaj**.
7. **Demo offline (tryb samolotowy):** zbuduj Release, żeby bundle JS był w aplikacji, a nie z Metro:
   `npx expo run:ios --device --configuration Release`. Model pobierz wcześniej (z internetem).

Ograniczenia darmowego konta: profil ważny **7 dni** (potem ponowny Run z Xcode), max 3 aplikacje na urządzeniu.

**Extended Virtual Addressing / Increased Memory Limit** (zalecane przez llama.rn): darmowy Personal Team ich nie obsługuje — podpis się nie uda. Dlatego są domyślnie wyłączone. Dla Bielika 1.5B nie są potrzebne. Z płatnym kontem: `KOTWICA_IOS_ENTITLEMENTS=1 npx expo prebuild -p ios --clean` (np. dla 4.5B na iPhone 15 Pro).

## RAM

`Model` pokazuje rozmiar modelu i RAM urządzenia. Rzeczywiste zużycie pamięci procesu: Xcode → Debug Navigator (⌘7) → Memory podczas działania aplikacji.

## Monitoring, powiadomienia, poranny check-in (A3)

- **Ustawienia → Monitoring i symulacja → „Włącz monitoring”**: zgoda na lokalizację (także w tle) i powiadomienia, geofence dla domu, celu i znanych miejsc (iOS: maks. 20), codzienne powiadomienie check-inu o `preferences.morningCheckInTime`.
- Każda próbka lokalizacji trafia do `evaluateTriggers` z core (T1–T5), potem do drabiny (`processEscalation`). **W tle bez LLM** (sama baza), a gdy aplikacji nie ma na ekranie, wysyłane jest lokalne powiadomienie „Czy pamięta Pan, dokąd Pan idzie?”. Dotknięcie otwiera ekran alarmu.
- Android: usługa pierwszoplanowa ze stałym powiadomieniem „Teraz: <zadanie>” (expo-location `foregroundService`). Na Androidzie niesprawdzone.
- Powiadomienia są wyłącznie lokalne (`enableRemoteNotifications: false`), więc działają z darmowym Apple ID i offline.
- **DEV:** symulowana lokalizacja (punkt z profilu albo „nieznane miejsce”) i trasy demo z `data/gpx/` odtwarzane 30× szybciej. Zegar aplikacji idzie wtedy według czasu z GPX, żeby T2/T4 zadziałały jak w scenariuszu. Po zmianie plików GPX: `node apps/mobile/scripts/gen-routes.mjs`.
- Symulator: `xcrun simctl privacy booted grant location-always com.grimsbybrothers.kotwica`, `xcrun simctl location booted set 52.19795,21.01215` (dom).
