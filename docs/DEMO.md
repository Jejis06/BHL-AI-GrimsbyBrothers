# Demo — scenariusz krok po kroku (5 min + 3 min pytań)

Prezentacja idzie po **mapie skarbów** (`docs/pitch/mapa-skarbow.png`): 9 przystanków dnia pana Jana, każdy to jeden agent. Narrator prowadzi historię, druga osoba obsługuje telefon i laptop i jest „córką” przy przystankach 7–8.

## Przed prezentacją (rano, ok. 15 min)

- [ ] Laptop podłączony do prądu, **tryb oszczędzania energii wyłączony** (macOS spowalnia wtedy Bielika z ~20 do ~6 tok/s).
- [ ] Ollama działa: `ollama list` pokazuje `SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0`.
- [ ] `git pull && npm install` z roota, potem `npm run typecheck && npm test` (zielone).
- [ ] **Nagranie zapasowe** z telefonu (przystanki 3–6) jest na laptopie, otwarte w odtwarzaczu.
- [ ] Telefon / symulator: aplikacja z pobranym modelem, tryb DEV z trasą GPX `t2-zla-strona`, **tryb samolotowy**.
- [ ] Prezentacja otwarta, slajd 1.

```bash
npm run demo
```

Komenda czyści stan demo, startuje serwer z „teraz” = niedziela 6.12, 10:40, uruchamia panel (http://127.0.0.1:5173) i rozgrzewa Bielika. Ctrl+C zamyka wszystko.

## Przebieg

| Czas | Slajd | Kto | Co robimy / mówimy |
|---|---|---|---|
| 0:00–0:35 | 2–4 | narrator | Historia: „Sobota, 8:40, Mokotów…” → nie ma prądu ani sieci → **dwa blackouty naraz**. Podnosimy telefon z ikoną samolotu: „To jest Wracamy. Działa w trybie samolotowym.” |
| 0:35–0:55 | 5 (mapa) | narrator | „Mapa dnia pana Jana — prawdziwe ulice Mokotowa, te same, po których prowadzi aplikacja. Skarb to dom.” Przystanki 1–2 jednym zdaniem: dane taty trafiają do córki tylko w domowym Wi-Fi. |
| 0:55–1:40 | 6 (Strażnik + Tłumacz) | telefon | **Film / na żywo**: zła trasa → telefon pyta → „nie wiem, boję się” → duże przyciski. Liczba: 56% → 74%, 4 ms, 126 MB. |
| 1:40–2:05 | 7 (Łącznik) | telefon | Jest zasięg → „Wyślij SMS do Anny” → gotowa wiadomość z ulicą i odległością od domu, jedno dotknięcie. Położenie tylko za zgodą. |
| 2:05–2:30 | 8 (Nawigator) | telefon | Wyłączamy sieć → Nawigator prowadzi ulicami do Ewy (polecenia po polsku, strzałka). 2 ms, mapa 826 KB. |
| 2:30–3:30 | 9 (Tropiciel + Kronikarz) | „córka” | **Na żywo w panelu:** Pulpit → przycisk **„Tata nie wrócił”** → *Plan poszukiwań taty*: 1) zadzwoń do Ewy (mieszka najbliżej kościoła), 2) ktoś zostaje w domu, 3–5) kościół 34% → bazarek 27% → park 24% trasą po ulicach z opisem, czego szukać, 6) do 12:03, potem 112. Odhaczamy krok, przewijamy do gotowego raportu → Drukuj. Jedno zdanie: „Dane taty nie opuszczają domu.” |
| 3:30–4:10 | 11 (halucynacje) | narrator | „Mały model kłamie — pokazujemy, jak go łapiemy”: czwartek → poniedziałek, wymyślona godzina, odwołanie zadania, wymyślone procenty. Model rozumie, kod liczy. |
| 4:10–4:40 | 10, 12 | narrator | Liczby i architektura: 6 agentów, 2 urządzenia, 0 chmury, 162 testy, CI. |
| 4:40–5:00 | 13 | narrator | Puenta: „Kiedy gaśnie światło — w mieście albo w pamięci — wracamy do domu. Razem.” |

Jeśli zostanie czas, w zakładce **Asystent** pytamy: „Tata nie wrócił do domu. Gdzie może być?”. Bielik odpowiada tymi samymi liczbami co ranking, w ok. 30 s, więc lepiej pokazać to z nagrania.

## Plan B

| Co padło | Co robimy |
|---|---|
| Telefon / symulator | Nagranie zapasowe przystanków 3–6. Bez nagrania: `npx tsx apps/agent/scripts/phone-scenario.ts` w terminalu. Ten sam potok co w aplikacji (Strażnik na trasie GPX → Tłumacz → przyciski → SMS → Nawigator do Ewy) zajmuje kilka sekund; z polskim modelem uruchom wcześniej `llama-server -m models/mmlw-e5-small-q8_0.gguf --embedding --pooling cls --port 8090`. |
| Ollama / Bielik | Panel działa bez modelu: mapa, Tropiciel i raport liczy kod. Czat pomijamy. |
| Panel | Slajd 9 ma ranking i źródła. Mówimy z niego. |
| Projektor / sieć na sali | Wszystko działa offline, z laptopa. |

## Po demo

```bash
git checkout data/profiles/jan-kowalski.json
```

To przywraca profil, jeśli test w JetBrains zapisał zmiany. Stan demo serwera jest w `data/state/demo` (poza gitem); `npm run demo` czyści go przy każdym starcie.

## Pytania jury: krótkie odpowiedzi

- **„Czy mały model wystarczy?”** Na telefonie model nie generuje tekstu, tylko klasyfikuje (126 MB, 4 ms, 74%). Wszystko, co dotyczy bezpieczeństwa, liczy kod, a ręczny przycisk „Wróć do domu” działa zawsze. Wyniki: `docs/eval.md`.
- **„Fałszywe alarmy?”** Progi są w profilu i zmienia je opiekunka. Odpowiedź „pamiętam” wycisza alarm na 30 min. Objazd do znanego miejsca nie wywołuje alarmu.
- **„Bateria i działanie w tle na iOS?”** W tle działają geofence i powiadomienia systemowe, a model ładuje się dopiero po otwarciu aplikacji. Nawigator i Tłumacz liczą w milisekundach.
- **„Prywatność?”** Zero chmury, sync tylko w domowym Wi-Fi, położenie w SMS-ie tylko za zgodą, dane w demo są syntetyczne.
- **„Skąd mapy?”** OpenStreetMap (ODbL). Wycinek dzielnicy pobieramy przy konfiguracji; skrypt jest w repo. Dla całej Warszawy plik będzie większy, ale format jest ten sam.
- **„Gdzie jest JetBrains / ACP?”** Ten sam silnik opiekuna działa po ACP w JetBrains IDE (`npm run agent`, `apps/agent/README.md`). W demo pokazujemy panel, bo to interfejs dla córki.
