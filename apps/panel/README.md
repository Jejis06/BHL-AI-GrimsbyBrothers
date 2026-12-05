# @kotwica/panel — panel opiekuna

Vite + React + TypeScript. Jednorazowa konfiguracja profilu pacjenta i podgląd dziennika (SPEC §9). Dane idą przez sync server z `apps/agent`. Walidacja jest ta sama co na telefonie: `safeParseProfile` z `@kotwica/core`.

## Uruchomienie

```bash
npm run agent:serve
```

```bash
npm run panel
```

Panel: http://127.0.0.1:5173. Łączy się z `http://127.0.0.1:8787` (zmienisz to przez `VITE_KOTWICA_SERVER`). Token pobiera sam z `/pairing`, bo działa na tym samym Macu.

## Widoki

- **Profil:** tożsamość, bliscy (kolejność = kolejność dzwonienia), miejsca z lat/lng i opisem rozpoznawczym, nawyki, zadania, leki, alergie, preferencje i progi wyzwalaczy. „Zapisz profil” waliduje dane (`ProfileSchema`) i wysyła `PUT /profile`, a serwer podbija `version`.
- **Dziennik zdarzeń:** czarna skrzynka z telefonu i agenta (alarmy, eskalacje, odpowiedzi pacjenta, akcje, decyzje modelu). Ma filtr po typie i odświeża się co 5 s.
- **Parowanie telefonu:** kod QR z adresem serwera w LAN i tokenem. Telefon go skanuje (API: [docs/sync-api.md](../../docs/sync-api.md)).

## Parowanie telefonu (Osoba A)

1. Mac i telefon muszą być w tej samej sieci Wi-Fi. Uruchom `npm run agent:serve`.
2. W panelu otwórz **Parowanie telefonu**.
3. W aplikacji zeskanuj QR (`expo-camera`) i odczytaj go przez `parsePairingPayload` z core.
4. Synchronizacja: `POST /events` → `POST /tasks` → `GET /profile` + `acceptServerProfile`. Szczegóły w [docs/sync-api.md](../../docs/sync-api.md).

Agent ACP (JetBrains Air) może pracować na tym samym stanie co panel. W `acp.json` ustaw `KOTWICA_PROFILE=<repo>/data/state/jan-kowalski.json` i `KOTWICA_LOG=<repo>/data/state/jan-kowalski.events.jsonl`.
