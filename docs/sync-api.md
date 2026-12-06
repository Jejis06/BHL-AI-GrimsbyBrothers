# API synchronizacji (telefon ↔ komputer opiekuna)

Serwer: `npm run agent:serve` na Macu opiekuna (`apps/agent/src/serve.ts`). HTTP w sieci lokalnej, port `8787` (`KOTWICA_PORT`). Telefon synchronizuje się, gdy jest w tej samej sieci; w terenie działa sam. Schematy i reguły łączenia są w `@kotwica/core` (`packages/core/src/sync`), więc telefon używa tych samych funkcji.

## Parowanie (QR)

Panel opiekuna pokazuje kod QR z treścią z `GET /pairing` (pole `qr`):

```json
{ "app": "kotwica", "apiVersion": 1, "url": "http://192.168.1.10:8787", "token": "…" }
```

Telefon: skan QR → `parsePairingPayload(text)` z core → zapis `url` i `token` w secure storage. `GET /pairing` odpowiada tylko na zapytania z localhost (panel na tym samym Macu) albo z poprawnym tokenem.

## Autoryzacja

Każdy endpoint poza `/health` i `/pairing` wymaga nagłówka `Authorization: Bearer <token>`. Token pochodzi z `KOTWICA_TOKEN` albo jest losowany przy pierwszym starcie i zapisywany w `data/state/token.txt`. Brak tokenu → `401`.

## Endpointy

| Metoda | Ścieżka | Ciało / parametry | Odpowiedź |
|---|---|---|---|
| GET | `/health` | — | `{ ok, app, apiVersion }` |
| GET | `/pairing` | — | `{ url, token, qr, apiVersion }` |
| GET | `/profile` | — | `Profile` (źródło prawdy u opiekuna) |
| PUT | `/profile` | `Profile` (panel) | zapisany `Profile`, `version` = max(przysłana, obecna) + 1 |
| GET | `/events` | `?since=<ISO>&type=<typ>` (można powtarzać `type`) | `{ events: Event[] }` |
| POST | `/events` | `{ events: Event[] }` | `{ added: number }` — dopisane po `id`, duplikaty pomijane |
| POST | `/tasks` | `{ tasks: Task[] }` | `{ added: string[], updated: string[], rejected: {id, reason}[], profileVersion }` (listy id, nie liczby) |

Błędy: `{ error, details? }` ze statusem `400` (zły JSON / schemat zod), `401`, `404`, `413` (ciało > 2 MB), `500`.

## Reguły łączenia

- **Profil opiekuna wygrywa.** Telefon pobiera `GET /profile` i przyjmuje go funkcją `acceptServerProfile(local, server)`: jeśli wersja serwera jest ≥ lokalnej, bierze profil serwera, ale dokłada swoje zadania pacjenta, których serwer jeszcze nie zna.
- **Zadania pacjenta** (`POST /tasks`, `mergePatientTasks`): nowe `id` z `source: "patient"` są dopisywane; istniejące zadania pacjenta podmieniane; w zadaniach opiekuna telefon może zmienić tylko `status`. Nieznane `placeId` i nowe zadania bez `source: "patient"` są odrzucane (`rejected`). Każda zmiana podbija `version`.
- **Zdarzenia** (`POST /events`, `mergeEvents`): dopisywane po `id`, dziennik tylko rośnie.

## Zalecany cykl na telefonie

1. Przy starcie aplikacji i co kilka minut, gdy serwer odpowiada na `/health`:
2. `POST /events` — zdarzenia od ostatniej udanej synchronizacji,
3. `POST /tasks` — zadania pacjenta zmienione od ostatniej synchronizacji,
4. `GET /profile` → `acceptServerProfile`,
5. zapis `lastSyncAt` i zdarzenia `sync` w lokalnym dzienniku.

## Przykład (curl)

```bash
curl -s -H "Authorization: Bearer $TOKEN" http://192.168.1.10:8787/profile
```

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" http://192.168.1.10:8787/events -d '{"events":[]}'
```
