# Zbiory danych — Wracamy

Opis wszystkich danych użytych w projekcie (wymóg regulaminu, SPEC §11).
**Żadne dane nie dotyczą prawdziwych osób.** W działającym systemie dane pacjenta nie opuszczają urządzeń (telefon ↔ komputer opiekuna w sieci lokalnej).

| # | Zbiór | Gdzie | Pochodzenie | Licencja |
|---|---|---|---|---|
| 1 | Syntetyczny profil pacjenta | `data/profiles/` | napisany ręcznie (z pomocą LLM) na hackathon | dane fikcyjne, do swobodnego użytku w projekcie |
| 2 | Współrzędne miejsc (Warszawa, Mokotów) | w profilu, `data/gpx/` | odczytane z mapy OpenStreetMap | ODbL 1.0, © OpenStreetMap contributors |
| 3 | Wytyczne komunikacji z osobą z demencją | `data/guidelines/` | streszczenia własnymi słowami z publicznych poradników | tekst własny; źródła podane w każdym pliku |
| 4 | Trasy GPX do symulacji | `data/gpx/` | wygenerowane skryptem z punktów kontrolnych | dane własne (współrzędne z OSM) |
| 5 | Modele językowe | poza repozytorium | Hugging Face / biblioteka Ollama | patrz §5 |
| 6 | Graf ulic Mokotowa (OSM) | `data/osm/` | wycinek OpenStreetMap z Overpass API, przekonwertowany skryptem | ODbL 1.0, © OpenStreetMap contributors |
| 7 | Syntetyczna historia lokalizacji (14 dni) | `data/history/` | wygenerowana skryptem: spacery prawdziwymi trasami A* po OSM | dane własne, fikcyjne |
| 8 | Zbiór testowy wypowiedzi pacjenta | `data/eval/` | 57 wypowiedzi napisanych ręcznie, z etykietami intencji | dane własne |

## 1. Syntetyczny profil pacjenta — `data/profiles/jan-kowalski.json`

- **Osoba fikcyjna:** Jan Kowalski, ur. 1948, emerytowany inżynier, wczesne stadium choroby Alzheimera, nadciśnienie. Imiona, nazwiska, telefony (`+48 600 …`) i numery mieszkań są zmyślone.
- **Zawartość:** tożsamość i forma zwracania się („Panie Janie”), 3 kontakty w kolejności dzwonienia (córka Anna, syn Piotr, koleżanka Ewa), 7 miejsc (dom, przychodnia z „zielonym szyldem”, apteka, bazarek, mieszkanie Ewy, kościół, park) z adresem, współrzędnymi, promieniem geofence i opisem rozpoznawczym, 3 stałe nawyki, 3 zadania na 6–7.12.2026, leki i alergie (tylko do karty ICE), preferencje i progi wyzwalaczy.
- **Format:** JSON zgodny z `ProfileSchema` (zod, `packages/core/src/schema/profile.ts`). Schemat sprawdza m.in. unikalność id, istnienie miejsca `home` i poprawność odwołań `placeId`.
- **Walidacja:** `npm test` — test `schema.test.ts` parsuje profil; testy narzędzi, wyzwalaczy i agenta działają na tym profilu.
- **Jak powstał:** ręcznie, z pomocą LLM, pod scenariusze demo (SPEC §14). Adresy to istniejące ulice Mokotowa, ale numery i opisy budynków są przybliżone lub wymyślone.
- **Zmiany w czasie działania:** agent ACP i sync server zapisują zmiany w kopii (`data/state/`, poza gitem) albo w pliku wskazanym przez `KOTWICA_PROFILE`. Każdy zapis podbija `version`.

## 2. OpenStreetMap (Warszawa)

- **Zastosowanie:** współrzędne miejsc w profilu (lat/lng, promienie geofence) i punkty kontrolne tras GPX.
- **Jak pozyskano:** współrzędne miejsc w profilu odczytaliśmy ręcznie z mapy openstreetmap.org. Do Nawigatora pobraliśmy wycinek bazy OSM (§6).
- **Licencja:** Open Database License (ODbL) 1.0 — https://www.openstreetmap.org/copyright. Atrybucja: „© OpenStreetMap contributors”.

## 3. Wytyczne komunikacji — `data/guidelines/*.md`

Pięć krótkich plików po polsku, napisanych **własnymi słowami** na podstawie publicznych poradników dla opiekunów. Każdy nagłówek sekcji to jednostka wyszukiwania i cytowania (`guidelines/<plik>#<sekcja>`). Sekcja „Źródła” na końcu pliku nie trafia do indeksu.

| Plik | Temat |
|---|---|
| `komunikacja-podstawy.md` | krótkie zdania, jedna informacja naraz, tempo, pytania zamknięte, forma grzecznościowa |
| `nie-testowac-pamieci.md` | bez „czy pamiętasz”, bez „przecież mówiłem”, nie zaprzeczać, uczucia ważniejsze niż fakty |
| `uspokajanie.md` | zagubienie i lęk: spokój, znajome „kotwice”, jeden następny krok, kiedy prosić o pomoc |
| `orientacja.md` | orientacja w czasie i miejscu, cel i powód wyjścia, opis miejsca zamiast adresu |
| `godnosc-samodzielnosc.md` | szacunek, prawo do decyzji i zmiany planu, potwierdzanie zapisów |

**Źródła** (dostęp 5.12.2026):
- Alzheimer's Association — Communication: https://www.alz.org/help-support/caregiving/daily-care/communications
- Alzheimer's Association — Wandering: https://www.alz.org/help-support/caregiving/stages-behaviors/wandering
- NHS — Communicating with someone with dementia: https://www.nhs.uk/conditions/dementia/living-with-dementia/communication/
- NHS — Living with dementia: https://www.nhs.uk/conditions/dementia/living-with-dementia/
- Alzheimer's Society (UK) — Communicating and dementia: https://www.alzheimers.org.uk/about-dementia/symptoms-and-diagnosis/symptoms/communicating-and-dementia
- Polskie Stowarzyszenie Pomocy Osobom z Chorobą Alzheimera: https://www.alzheimer-waw.pl/

**Użycie:** `packages/core/scripts/build-guidelines.mjs` wbudowuje pliki w `@kotwica/core` (`src/rag/guidelines.generated.ts`), żeby działały na telefonie bez systemu plików. Wyszukiwanie: BM25 z prostym stemmingiem dla polskiego (`packages/core/src/rag/bm25.ts`). Dwa najlepiej pasujące fragmenty trafiają do promptu systemowego, pozostałe są dostępne narzędziem `search_guidelines`.

## 4. Trasy GPX — `data/gpx/`

Generowane skryptem `node data/gpx/make-gpx.mjs`: interpolacja między punktami kontrolnymi co ~35 m, jeden punkt co 30 s (tempo spaceru ~1,2 m/s). Używane w trybie DEV aplikacji (symulowana lokalizacja) i w teście `packages/core/test/gpx-scenarios.test.ts`, który odtwarza trasy przez wyzwalacze.

| Plik | Scenariusz (SPEC §14) | Kontekst | Oczekiwane |
|---|---|---|---|
| `t2-zla-strona.gpx` | 7.12, 8:35. Wyjście do przychodni, po kilku minutach skręt na południe | aktywne zadanie `t2` (dr Nowak) | T2 oddalanie się → L1 pytanie → „Nie” → L2 przypomnienie z opisem przychodni |
| `objazd-do-ewy.gpx` | 7.12, 8:35. Zamiast do przychodni — do Ewy na Narbutta | `t2` + odpowiedź „Idę najpierw do Ewy” | `changed_plan` → `add_detour(ewa-home)`, T2 milknie |
| `noc.gpx` | 6.12, 23:30. Wyjście z domu na wschód | brak zadania, tryb samolotowy | T4 noc → brak reakcji → L2 → L3 → bez sieci L4 karta ICE |

## 5. Modele językowe

Modele nie są zbiorem danych projektu, ale opisujemy je dla przejrzystości. Pliki `*.gguf` są w `.gitignore` i nie trafiają do repozytorium.

| Model | Gdzie | Źródło | Licencja |
|---|---|---|---|
| Bielik-4.5B-v3.0-Instruct (Q8_0) | Mac, Ollama (ACP, testy promptów) | `ollama pull SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0`; karta: https://huggingface.co/speakleash/Bielik-4.5B-v3.0-Instruct | Apache 2.0 — sprawdź kartę modelu |
| Bielik-1.5B / 4.5B-v3.0-Instruct GGUF | telefon (llama.rn) | https://huggingface.co/speakleash | Apache 2.0 — sprawdź kartę modelu |
| Qwen3-4B (plan B) | opcjonalnie, Ollama | `ollama pull qwen3:4b` | Apache 2.0 |
| sdadas/mmlw-e5-small (model decyzyjny Tłumacza) | telefon (llama.rn), laptop (llama.cpp) | https://huggingface.co/sdadas/mmlw-e5-small → GGUF Q8_0 (126 MB) skryptem `apps/agent/scripts/convert-embedding-model.sh` | Apache 2.0 |

Wyniki testów promptów na Bieliku: [docs/eval.md](eval.md).

## 6. Graf ulic Mokotowa — `data/osm/`

Wycinek OpenStreetMap (prostokąt 52.188–52.212 N, 20.995–21.030 E), pobrany 5.12.2026 z Overpass API. Zawiera drogi i chodniki, którymi da się przejść pieszo. Skrypt `packages/core/scripts/build-street-graph.mjs` zamienia go na zwarty graf: 23 tys. węzłów, 27 tys. odcinków, 160 nazw ulic, 826 KB. Zapytanie, liczby i licencja (ODbL): [data/osm/README.md](../data/osm/README.md). Graf służy Nawigatorowi (trasa A*) oraz mapom SVG w telefonie, panelu i prezentacji.

## 7. Syntetyczna historia lokalizacji — `data/history/`

`jan-kowalski.events.jsonl` to 2240 zdarzeń z 14 dni (22.11–5.12.2026): próbki GPS i 2 nocne alarmy. Generator `apps/agent/scripts/gen-history.ts` jest deterministyczny (stałe ziarno):
- noc i poranek w domu;
- pon–sob spacer w parku, w niedzielę msza;
- w środę herbata u Ewy, bazarek, apteka;
- **ławka przy kawiarni na Puławskiej, której nie ma w profilu**: wykrywanie miejsc ma ją znaleźć;
- przejścia liczone prawdziwą trasą A* po grafie OSM, próbka co 2 min w ruchu i co 10 min na postoju.

Historia jest fikcyjna i służy do testów (`history-learn.test.ts`), panelu (mapa, analityka) i Tropiciela.

## 8. Zbiór testowy wypowiedzi — `data/eval/`

`utterances.jsonl`: 57 krótkich wypowiedzi osoby starszej w 7 klasach intencji (go_home, go_place, contact, scared, lost, ok, unknown). Są potoczne, z literówkami, a 3 są nie na temat. Napisaliśmy je ręcznie, rozłącznie z przykładami klasyfikatora (`INTENT_EXAMPLES` w core). Wyniki: [eval.md](eval.md).
