# Zbiory danych — Kotwica

> Szkielet wg SPEC §11 (wymóg regulaminu: opis zbioru danych). Uzupełnia osoba B (B5).
> Żadne dane nie dotyczą prawdziwych osób. Dane pacjenta nie opuszczają urządzeń.

## 1. Syntetyczne profile pacjentów — `data/profiles/`

| | |
|---|---|
| Pochodzenie | Wygenerowane ręcznie / z pomocą LLM na potrzeby hackathonu |
| Osoby i adresy | Fikcyjne (adresy na Mokotowie dobrane tak, by współrzędne były realistyczne) |
| Format | JSON zgodny z `ProfileSchema` (`packages/core/src/schema/profile.ts`, zod) |
| Walidacja | `npm test` (test `schema.test.ts` parsuje każdy profil) |
| Pliki | `jan-kowalski.json` — Jan Kowalski, 78 lat, Mokotów; 3 kontakty, 7 miejsc, 3 nawyki, 3 zadania (6–7.12.2026) |
| Licencja | TODO |

TODO: opis pól, sposób generowania, ewentualne kolejne profile (np. inny ton, inne miasto).

## 2. OpenStreetMap (Warszawa)

| | |
|---|---|
| Zastosowanie | Współrzędne miejsc w profilach; opcjonalnie mapa offline (stretch) |
| Źródło | https://www.openstreetmap.org |
| Licencja | ODbL 1.0 — „© OpenStreetMap contributors” |

TODO: jak pobrano współrzędne, wersja/zakres ekstraktu, jeśli powstanie mapa offline.

## 3. Wytyczne komunikacji z osobą z demencją — `data/guidelines/`

| | |
|---|---|
| Zastosowanie | RAG (`search_guidelines`), doklejane do system promptu |
| Forma | Streszczenia własnymi słowami (markdown, sekcje = jednostki wyszukiwania) |
| Źródła | TODO: linki (np. Alzheimer's Association, NHS, polskie stowarzyszenia alzheimerowskie) |

TODO: lista plików, źródło każdej sekcji, data dostępu.

## 4. Trasy GPX do symulacji — `data/gpx/`

| | |
|---|---|
| Zastosowanie | Scenariusze demo (SPEC §14) w symulatorze iOS |
| Pochodzenie | TODO: narysowane ręcznie / wygenerowane na podstawie OSM |

TODO: lista scenariuszy (np. `t2-zla-strona.gpx`, `objazd-do-ewy.gpx`, `noc.gpx`) i oczekiwane wyzwalacze.

## 5. Modele językowe (nie są zbiorem danych, ale dla przejrzystości)

Bielik-1.5B / 4.5B-v3.0-Instruct (GGUF), pobierane przy pierwszym uruchomieniu; nie są w repozytorium.
TODO: licencje modeli, linki do kart modeli na Hugging Face.
