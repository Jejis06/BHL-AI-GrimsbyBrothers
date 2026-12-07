# Wracamy — opis projektu

Wracamy to lokalny system wieloagentowy dla osób z chorobą Alzheimera i ich opiekunów. Pomaga pacjentowi bezpiecznie wrócić do domu, gdy traci orientację, a opiekunowi pomaga go odnaleźć. Działa bez internetu, bez chmury i bez prądu w sieci, bo wszystkie modele AI i całe przetwarzanie danych zostają na telefonie pacjenta i na laptopie opiekuna.

Projekt powstał na hackathon BEST Hacking League, zadanie AI „Lokalni agenci: Modele Odporne na Kryzys”.

---

## 1. Problem

Osoba z chorobą Alzheimera może w trakcie zwykłego wyjścia z domu nagle przestać wiedzieć, kim jest, po co wyszła i dokąd idzie. Taki „blackout pamięci” jest groźny w każdych warunkach. Najgroźniejszy jest wtedy, gdy jednocześnie zawodzi infrastruktura:

- nie ma prądu, sieci komórkowej ani internetu;
- aplikacje chmurowe (mapy, asystenci głosowi, lokalizatory) przestają działać;
- opiekun jest nieosiągalny albo nie wie, gdzie szukać;
- otoczenie wygląda inaczej niż zwykle (ciemne witryny, tłum, zamknięte sklepy).

Istniejące rozwiązania mają trzy słabości:

1. **Zależą od chmury.** Lokalizatory GPS i asystenci głosowi przestają działać razem z siecią.
2. **Są pasywne.** Czekają, aż pacjent sam poprosi o pomoc, a osoba zagubiona często nie wie, że jej potrzebuje.
3. **Odbierają godność.** Traktują pacjenta jak obiekt nadzoru: testują pamięć, mówią „przecież mówiłem”, nie pozwalają samemu zmienić planu.

## 2. Dla kogo

| Użytkownik | Kim jest | Czego potrzebuje |
|---|---|---|
| **Pacjent** | Osoba we wczesnym lub średnim stadium choroby Alzheimera, która nadal sama wychodzi z domu (do lekarza, do sklepu, do znajomych). | Prostej pomocy w chwili zagubienia: kim jestem, po co wyszedłem, jak wrócić. Bez technicznego języka, bez testowania pamięci. |
| **Opiekun** | Członek rodziny (np. córka) albo opiekun zawodowy. Często pracuje i nie może towarzyszyć pacjentowi cały czas. | Spokoju na co dzień, informacji, gdy coś jest nie tak, a w kryzysie konkretnej odpowiedzi na pytanie „gdzie może być tata?”. |
| **Służby i przechodnie** | Policja, osoba na ulicy, która widzi zagubionego seniora. | Szybkiej informacji, kim jest ta osoba, do kogo zadzwonić i jak z nią rozmawiać. |

## 3. Co rozwiązuje

- **Pacjent nie zostaje sam, gdy zawiedzie sieć.** Telefon działa w 100% offline: model językowy, mapa ulic, trasa do domu i karta ICE są na urządzeniu.
- **Pomoc przychodzi sama.** Aplikacja wykrywa nietypową sytuację (zła trasa, nieznane miejsce, spóźnienie, wyjście w nocy) i sama zagaduje pacjenta, zamiast czekać na prośbę.
- **Pomoc jest stopniowana.** Najpierw delikatne pytanie, potem przypomnienie celu i drogi, potem kontakt z bliskim, a na końcu karta dla przechodnia. Jeśli pacjent odpowie, że pamięta, aplikacja się wycisza.
- **Opiekun wie, gdzie szukać.** W blackoucie, bez lokalizacji na żywo, laptop opiekuna liczy ranking miejsc, w których pacjent najpewniej jest, i przygotowuje raport dla policji.
- **Dane zostają w rodzinie.** Nic nie trafia do chmury. Telefon i laptop łączą się tylko w domowej sieci.
- **Pacjent zachowuje godność i samodzielność.** Sam dodaje zadania i zmienia plan. Asystent mówi krótko, w formie grzecznościowej z profilu („Panie Janie”) i nigdy nie sprawdza pamięci.

## 4. Na co pozwala

### Pacjent (telefon)

- **„Kim jestem”, „Dokąd idę”, „Wróć do domu”, „Zadzwoń”:** duże kafelki działające nawet bez modelu AI, z danymi z profilu.
- **Rozmowa z asystentem po polsku**, głosowo i tekstowo. Asystent odpowiada na „po co tu jestem?”, przypomina plan dnia i zadania. Każdy fakt pochodzi z profilu i ma źródło.
- **Dodawanie zadań i zmiana planu**, np. „jutro o 11 apteka”. Asystent czyta propozycję na głos i zapisuje dopiero po potwierdzeniu.
- **Automatyczne alarmy:** pytanie „Czy pamięta Pan, dokąd Pan idzie?” z odpowiedziami „Pamiętam”, „Nie pamiętam”, „Zmieniłem plan” albo dowolnym tekstem.
- **Tryb kryzysowy „Pomóż mi”:** pacjent mówi, co czuje („nie wiem, gdzie jestem, boję się”), a aplikacja zamienia to na 2–4 duże przyciski (do domu, do celu zadania, do znajomego, telefon do córki, karta ICE).
- **Nawigacja piesza offline** po prawdziwych ulicach, z poleceniami po polsku („Skręć w lewo w ul. Racławicką, 120 m”), mapą i strzałką kierunku.
- **Gotowy SMS do bliskich** z ulicą, odległością od domu, kierunkiem i linkiem do mapy (link tylko dla osób, które mają na to zgodę). Bez zasięgu wiadomość czeka w kolejce.
- **Karta ICE** na pełnym ekranie: kim jest pacjent, na co choruje, do kogo zadzwonić, jak z nim rozmawiać.
- **Czytanie na głos** wszystkich ważnych komunikatów.

### Opiekun (laptop: panel w przeglądarce i agent)

- **Jednorazowa konfiguracja profilu:** tożsamość, adres, kontakty ze zgodami na udostępnianie położenia, znane miejsca na mapie, nawyki, zadania, leki, alergie.
- **Parowanie telefonu kodem QR** i automatyczna synchronizacja w domowej sieci.
- **Pulpit i dziennik zdarzeń:** alarmy, odpowiedzi pacjenta, decyzje, wysłane SMS-y, ostatnia pozycja.
- **Analityka miejsc:** system sam wykrywa z historii GPS miejsca, w których pacjent często bywa. Opiekun je zatwierdza i nazywa.
- **„Plan na jutro”:** przegląd i edycja zadań, także tych dodanych przez pacjenta.
- **„Gdzie jest tata?”:** ranking miejsc do sprawdzenia, z uzasadnieniem i źródłem dla każdego, plan poszukiwań i godzina, do której szukać samemu, zanim zadzwonić pod 112.
- **Raport dla policji:** gotowy dokument z danymi, lekami, alergiami, ostatnią pozycją i listą miejsc do sprawdzenia.
- **Asystent opiekuna:** rozmowa z lokalnym modelem („Jakie zadania ma tata jutro?”, „Dodaj wizytę u dr Nowak w czwartek o 10”), także z poziomu JetBrains Air przez protokół ACP. Zapisy wymagają potwierdzenia.

## 5. Jak to działa

### Zasada przewodnia: kod wykrywa i decyduje, AI rozumie i proponuje

Wszystko, co krytyczne dla bezpieczeństwa, jest deterministyczne i pokryte testami: wykrywanie sytuacji, drabina alarmów, trasa, ranking miejsc, treść SMS-a. Modele AI robią to, czego nie da się dobrze zrobić regułami: rozumieją wolny tekst w stresie, odpowiadają po ludzku i piszą krótkie podsumowania. Model nigdy nie podejmuje sam decyzji krytycznej.

### Sześciu agentów na dwóch urządzeniach

| Agent | Urządzenie | Rola | Silnik |
|---|---|---|---|
| **Strażnik** | telefon | Wykrywa złą trasę, nieznane miejsce, spóźnienie, wyjście w nocy. Prowadzi drabinę alarmów L0–L4. | kod + nadzorowana propozycja modelu |
| **Tłumacz** | telefon | Zamienia wypowiedź pacjenta na intencję (do domu, do miejsca, kontakt, strach, zagubienie) i 2–4 przyciski. | polski model embeddingowy + słowa kluczowe |
| **Nawigator** | telefon | Trasa piesza po ulicach, offline. | algorytm A* na grafie OpenStreetMap |
| **Łącznik** | telefon | Wybiera, kogo powiadomić, i składa SMS z faktów. | kod |
| **Tropiciel** | laptop | „Gdzie może być?”: ranking miejsc z planu dnia, nawyków, historii i zasięgu pieszo. | kod liczy, model pisze brief |
| **Kronikarz** | laptop | Raport dla policji, podsumowanie dnia, plan na jutro. | kod + model |

### Drabina alarmów

| Poziom | Co się dzieje |
|---|---|
| L0 | Cisza, monitoring w tle. |
| L1 | Pytanie „Czy pamięta Pan, dokąd Pan idzie?” (powiadomienie i głos). |
| L2 | Przypomnienie celu, kierunek, odległość i przycisk „Wróć do domu”. |
| L3 | Telefon lub SMS do opiekuna. Bez sieci wiadomość czeka w kolejce. |
| L4 | Karta ICE na pełnym ekranie i komunikat dla przechodnia. |

Brak odpowiedzi podnosi poziom. Odpowiedź „pamiętam” albo „zmieniłem plan” obniża go i wycisza alarmy na ustalony czas.

### Wyzwalacze

- **Nieznane miejsce:** pacjent jest poza wszystkimi znanymi miejscami dłużej niż próg i nie ma aktywnego zadania.
- **Oddalanie się:** odległość do celu zadania rośnie.
- **Spóźnienie:** termin zadania minął, a pacjenta nie ma u celu.
- **Noc:** wyjście z domu w godzinach nocnych.
- **Poranny check-in:** plan dnia i pytanie „Co Pan dziś planuje?”.

Progi (minuty, godziny nocne) ustawia opiekun w profilu.

### Ranking „Gdzie może być?”

Tropiciel liczy wynik każdego miejsca z kilku źródeł, uwzględniając aktualną godzinę i dzień tygodnia:

- dzisiejsze zadania z przypisanym miejscem (im bliżej terminu, tym wyżej);
- nawyki pasujące do dnia tygodnia i godziny;
- historię GPS „o tej porze” (wykryte postoje i ich rozkład godzinowy);
- ostatnią znaną pozycję i czas od niej, z których wynika zasięg pieszo seniora. Miejsca poza zasięgiem są mocno obniżane.

Każda pozycja rankingu ma listę powodów i źródeł. Model językowy dostaje gotowy ranking i pisze z niego tylko krótki brief dla osoby, która wychodzi szukać.

## 6. Bezpieczeństwo AI i ochrona przed halucynacją

1. **Fakty tylko z profilu.** Model nie zna pacjenta. Dane dostaje wyłącznie przez narzędzia tylko do odczytu (tożsamość, kontakty, plan dnia, bieżący kontekst, droga do domu, wytyczne). Każdy wynik niesie źródło, np. `profile.contacts[0]`. Odpowiedź z faktem bez źródła jest odrzucana. Gdy danych brak, asystent mówi „Nie wiem, zadzwońmy do córki”.
2. **Zamknięta lista akcji.** Model może tylko zaproponować akcję z whitelisty (dodaj zadanie, objazd, zadzwoń, eskaluj, pokaż kartę ICE, powiedz). Kod waliduje ją schematem i względem profilu.
3. **Każdy zapis wymaga potwierdzenia człowieka.**
4. **Asymetryczny strażnik decyzji.** Model może podnieść poziom alarmu swobodnie, ale obniżyć najwyżej o jeden. Przy oznakach stresu obowiązuje minimalny poziom. Gdy model nie odpowie na czas, działa sama logika deterministyczna.
5. **Wymuszony format.** Odpowiedź modelu musi spełniać schemat JSON (`say`, `citations`, `actions`), egzekwowany na poziomie generowania tokenów.
6. **Wytyczne komunikacji (RAG).** Model dostaje fragmenty zasad rozmowy z osobą z demencją (godność, nie testować pamięci, uspokajanie, orientacja), wyszukiwane algorytmem BM25.
7. **Dziennik czarnej skrzynki.** Każde zdarzenie istotne dla bezpieczeństwa, w tym odrzucone propozycje modelu, jest zapisywane do późniejszej analizy.

## 7. Technologie

### Architektura

Monorepo TypeScript (npm workspaces). Cała logika jest w jednym wspólnym pakiecie, a aplikacje to cienkie powłoki.

| Część | Technologie | Rola |
|---|---|---|
| `packages/core` | TypeScript (strict, ESM), zod, vitest | Logika biznesowa jako czyste funkcje bez zależności od platformy: wyzwalacze, eskalacja, akcje, agenci, ranking, trasa, synchronizacja, dziennik. Ten sam kod działa na telefonie, w agencie i w panelu. |
| `apps/mobile` | React Native 0.88, Expo SDK 58 (dev build), llama.rn, expo-location, expo-task-manager, expo-notifications, expo-speech, expo-network, expo-secure-store, react-native-svg | Aplikacja pacjenta na iOS i Androida. |
| `apps/agent` | Node.js, `@agentclientprotocol/sdk` (ACP), Ollama | Agent opiekuna (JetBrains Air) i serwer synchronizacji HTTP w sieci lokalnej. |
| `apps/panel` | React 19, Vite | Panel opiekuna w przeglądarce. |

### Modele AI (wszystkie lokalne)

| Model | Gdzie działa | Do czego |
|---|---|---|
| Bielik 1.5B v3.0 Instruct (GGUF, Q8_0 lub Q4_K_M) | telefon, przez llama.rn (llama.cpp) | Rozmowa z pacjentem, propozycje decyzji. Wariant na słabszy sprzęt. |
| Bielik 4.5B v3.0 Instruct (GGUF, Q4_K_M) | telefon z 8 GB RAM | Mocniejsza wersja asystenta pacjenta. |
| Bielik 4.5B v3.0 Instruct (Q8_0) | laptop, przez Ollama | Asystent opiekuna, brief Tropiciela, Kronikarz. |
| mmlw-e5-small (GGUF Q8_0, ok. 126 MB) | telefon, przez llama.rn | Tłumacz: klasyfikacja intencji metodą k-NN po wektorach, w 21–152 ms. |

Bielik to polski model od SpeakLeash, więc dobrze rozumie polszczyznę. Kwantyzacja do 4–8 bitów pozwala uruchomić go na telefonie. Modele pobiera się raz przy konfiguracji, potem działają offline. Gdy modelu nie ma albo się ładuje, kafelki i Tłumacz (na słowach kluczowych) działają dalej.

### Pozostałe technologie i dane

- **OpenStreetMap (ODbL):** wycinek ulic Mokotowa skompresowany do grafu JSON. Trasa liczona algorytmem A* z heurystyką haversine.
- **Wykrywanie miejsc:** algorytm stay points (postoje w małym promieniu przez minimalny czas), grupowanie postojów i statystyki godzin oraz dni tygodnia.
- **Synchronizacja:** HTTP w sieci lokalnej, parowanie kodem QR z adresem i tokenem. Profil jest wersjonowany (optimistic concurrency). Profil od opiekuna wygrywa, a zadania pacjenta i zdarzenia są dopisywane bez nadpisywania.
- **Platformy mobilne:** na iOS model AI nie działa w tle, więc tło obsługują geofence regionów i powiadomienia lokalne. Na Androidzie działa usługa foreground ze stałym powiadomieniem.
- **Dane:** syntetyczny profil pacjenta, syntetyczna historia lokalizacji, trasy GPX do testów, zbiór testowy wypowiedzi do oceny Tłumacza. Opis w [DATASET.md](DATASET.md).

## 8. Prywatność

- Dane nie opuszczają urządzeń. Telefon i laptop łączą się tylko w sieci lokalnej.
- Położenie trafia tylko do kontaktów, które mają na to zgodę w profilu.
- Token parowania jest przechowywany w bezpiecznym magazynie systemu.
- Raport dla policji powstaje lokalnie, bo zawiera dane wrażliwe.

## 9. Jakość

- TypeScript strict i walidacja zod na wszystkich granicach (profil, akcje, odpowiedzi modelu).
- 169 testów jednostkowych (vitest) w pakiecie core. Pokrywają wyzwalacze, eskalację, akcje, ranking, trasę i synchronizację.
- CI w GitHub Actions: typecheck wszystkich części i testy przy każdym PR.
- Testy end-to-end na symulatorze iPhone'a z odtwarzaniem tras GPX: [apps/mobile/E2E-RAPORT.md](../apps/mobile/E2E-RAPORT.md).

## 10. Ograniczenia i dalszy rozwój

- Mapa ulic obejmuje na razie Mokotów. Skrypt `build-street-graph.mjs` generuje graf z dowolnego wycinka OpenStreetMap.
- Profil i dane są syntetyczne. Wdrożenie wymagałoby badań z pacjentami i opiekunami oraz oceny zgodności z RODO i przepisami o wyrobach medycznych.
- Kolejne kroki: Live Activity na iOS jako stała karta zadania, więcej miast, rozpoznawanie mowy offline, testy z użytkownikami.
