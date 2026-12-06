# Test end-to-end (A6): telefon + laptop opiekunki — 6.12, 07:05–07:30

Środowisko: symulator iPhone 16 Pro (CPU, bez Metala), `npm run demo` (serwer :8787 + panel :5173), Ollama z Bielikiem 4.5B, model Tłumacza `mmlw-e5-small-q8_0.gguf` (132 440 640 B) w `Documents/models/`.

## Krok 1: telefon sam (przystanki 3–6)

| # | Punkt | Wynik | Commit |
|---|---|---|---|
| 0 | Tłumacz używa modelu (metoda `embedding`, nie `keywords`) | **naprawione**: aplikacja znała tylko wielojęzyczny e5. Dodany polski mmlw (pooling `cls`), wybierany, gdy plik jest w telefonie | 31f318a |
| 1 | Start: imię, „Działa też bez internetu”, bieżące zadanie, kafelki, pasek „Wróć do domu” + „Karta ICE” | OK. Po starcie aplikacja wracała do nocnego alarmu L4 sprzed kilku godzin (stan z dysku), dlatego przed demo trzeba ją wyczyścić (patrz niżej) | — |
| 2 | GPX `t2-zla-strona`: T2 po ~10 min, telefon pyta głosem | OK (T2: „oddala się od celu od 10 min, +597 m”). **Naprawione**: przed pytaniem model decyzyjny na CPU symulatora myślał 27 s (limit 120 s). Teraz 6 s jak na telefonie, potem baza | 7ce1501 |
| 3 | „nie wiem, boję się” → uspokojenie + 2–4 przyciski, „Zadzwoń do: Anna” na górze | **Naprawione**: tekst z ekranu alarmu szedł tylko do drabiny (wynik: L3 i od razu telefon). Teraz trafia do Tłumacza: `intent_classified` scared, embedding, 21 ms, potem `crisis_options_shown` [call:anna, calm, nav:home, nav:park] | cf25de8 |
| 4 | „Wyślij SMS do Anny”: treść, kompozytor, `contact_drafted` | OK. Bez zgody: „…Jan boi się. Mówi: „nie wiem, boje sie”. Proszę zadzwonić.” Ze zgodą (`shareLocation: true` ustawione przez API opiekuna): „…Jest przy ul. Jana Bytnara „Rudego”. Dom: około 510 metrów, kierunek północ. Położenie: link OSM”. W symulatorze otwiera się aplikacja Wiadomości | — |
| 5 | Brak sieci: „Idę do: Mieszkanie Ewy”, SMS w kolejce, po powrocie sieci kolejka się opróżnia | OK. Po powrocie sieci baner „Sieć wróciła. Czeka wiadomość do: Anna” z przyciskiem „Wyślij SMS” (iOS nie pozwala wysłać SMS-a bez dotknięcia). **Naprawione**: baner był tylko na Start i ekranie alarmu, teraz jest też w Tłumaczu | cf25de8 |
| 6 | Nawigator do Ewy: ulice, polecenie, strzałka, metry/minuty, przeliczenie, „na miejscu” | OK: 1050 m, liczenie 3 ms. Po zejściu z trasy przeliczona (1415 m, 1 ms). Na miejscu: „Jest Pan na miejscu: Mieszkanie Ewy. Kamienica z czerwonej cegły, domofon numer 12, w bramie stoi rower.” Zdarzenia `route_started` i `route_arrived` są. **Naprawione**: strzałka wskazywała północny wschód, a trasa szła na północ (patrz błąd B3) | bbf6ed1 |
| 7 | Karta ICE: dane, leki, alergia, grupa krwi, „Zadzwoń”, „Przeczytaj na głos” | OK, ze źródłami | — |
| 8a | „Pamiętam” → wyciszenie | OK: L1 → L0, snooze 30 min | — |
| 2b | Po alarmie trasa GPX leciała dalej w tempie 30×, więc „3 min bez odpowiedzi” mijały w 6 s i drabina sama szła na L2 | **naprawione**: odtwarzanie trasy staje, gdy pojawia się alarm (pacjent przystaje), a dalej zegar idzie 1× | (ten PR) |
| 8b | Brak odpowiedzi → drabina do karty ICE | OK (potwierdzone nocą na tym symulatorze: T4 → L4 `show_ice_card`). **Naprawione**: po końcu trasy GPX zegar symulacji stawał w miejscu, więc drabina nie mogła już przejść dalej | 7ce1501 |

## Krok 2: telefon + laptop

| # | Punkt | Wynik | Commit |
|---|---|---|---|
| 1 | Parowanie: treść QR wklejona w Ustawienia | **Naprawione**: iOS zamienia `"` na cudzysłowy drukarskie, wtedy „To nie jest kod parowania Kotwicy.” Teraz tekst jest normalizowany przed parsowaniem | 11461af |
| 2 | Status „Ostatnia synchronizacja” | OK („wysłano 60 zdarzeń”). **Naprawione**: liczby zadań pokazywały się jako „+/~”, bo serwer zwraca listy, a nie liczby | 11461af |
| 3 | Zdarzenia telefonu w „Dzienniku zdarzeń” i przez `curl /events` | OK: Tłumacz: intencja / przyciski, Łącznik: wiadomość, Nawigator: start / na miejscu, lokalizacja. **Naprawione**: po trasie GPX (znaczniki z 7.12) filtr „ts ≥ ostatnio wysłane” gubił zdarzenia z czasem rzeczywistym. Teraz wysyłka idzie po liczbie zdarzeń | 11461af |
| 4 | „Dodaj: jutro o 12 apteka” → TAK → panel „Plan na jutro” z „dodane przez tatę” | Telefon OK (Bielik 4.5B przez Ollamę, 32,9 s, źródła, potwierdzenie). Serwer OK (`source: patient`, wersja 3). Panel: „opiekun”, dopóki strony nie przeładujesz (**błąd B1**) | — |
| 5 | Panel: „Zatwierdź i nazwij” → telefon pobiera profil, Nawigator może tam prowadzić | OK: wersja 4, „Ławka przy kawiarni” `confirmed: true` na telefonie, `navigablePlaces` ją obejmuje | — |
| 6 | Błędy synchronizacji (401, format, duplikaty) | Brak po naprawach wyżej. Serwer pomija duplikaty po `id` | — |

## Liczby do slajdu (symulator, CPU)

- Tłumacz (mmlw-e5-small Q8_0, 126 MB): wczytanie 0,4 s, 60 przykładów osadzonych w 0,2 s, **klasyfikacja 21–28 ms** (pierwsza 102 ms). Na telefonie z Metalem będzie szybciej.
- Nawigator: **trasa 1050 m w 3 ms**, przeliczenie w 1 ms.
- Rozmowa przez Ollamę (Bielik 4.5B Q8_0 na Macu): 32,9 s na odpowiedź z akcją (prompt 4109 tokenów).
- Model decyzyjny Bielik 1.5B na CPU symulatora: 27 s, więc na symulatorze zawsze zadziała baza po 6 s.

## Błędy poza `apps/mobile` (dla Osoby B)

**B1. Panel: nie odświeża profilu (`apps/panel/src/App.tsx`), co grozi utratą danych.**
- Kroki: panel otwarty → telefon dodaje zadanie i synchronizuje → zakładka „Plan na jutro”.
- Oczekiwane: „dodane przez tatę”.
- Faktyczne: „opiekun”. `TomorrowView` szuka zadania w `profile` wczytanym przy starcie (wersja 1), a `analytics` jest już nowe. Po F5 jest poprawnie.
- Gorsze: zapis z nieodświeżonego panelu („Zatwierdź i nazwij”, edytor profilu) robi `PUT /profile` ze starym profilem. Serwer bierze `max(version)+1`, więc nadpisze zadania pacjenta i zmiany zgody.
- Propozycja: odświeżać `profile` razem z dziennikiem (co 5 s albo po zmianie `version` w `/analytics`). W `TomorrowView` nieznane zadanie nie powinno być domyślnie „opiekun”.
- **Na demo: F5 w panelu przed pokazaniem planu i przed zapisem.**

**B2. Profil demo: żaden kontakt nie ma `shareLocation: true` (`data/profiles/jan-kowalski.json`).**
- Slajd 7 / DEMO.md: „gotowa wiadomość z ulicą i odległością od domu”.
- Teraz SMS ma tylko „Proszę zadzwonić.” (zasada prywatności działa poprawnie).
- Propozycja: `"shareLocation": true` u Anny. Wtedy SMS zawiera ulicę, odległość, kierunek i link (sprawdzone na serwerze demo).

**B3. Core `routeProgress`: strzałka celuje w najbliższy następny węzeł (`packages/core/src/navigator/index.ts`).**
- Gdy węzeł jest kilka metrów obok pozycji, kierunek bywa przypadkowy (np. wschód zamiast północy).
- Obejście w telefonie: patrzymy 25 m do przodu (`lookAheadBearing`, bbf6ed1). Warto przenieść to do core.
- Przy okazji: jedno polecenie „Idź chodnikiem, 1415 m” przykrywa skręt na początku trasy, bo krótkie odcinki są scalane.

**B4. Panel „Dziennik zdarzeń”: kolejność i opis.**
- Zdarzenia są w kolejności dodania, a nie po czasie, więc zdarzenia z trasy GPX (7.12) mieszają się z dzisiejszymi.
- `patient_answer` z trybu kryzysowego pokazuje „→ ?”, bo nie ma `classification`. Lepiej „(Tłumacz)” albo intencja z następnego zdarzenia.

**B5. `docs/sync-api.md`: `POST /tasks` zwraca listy id (`added: []`), a dokument mówi o liczbach.** Telefon obsługuje oba formaty.

**B6. `npm run demo` przy każdym starcie losuje nowy token**, bo czyści `data/state/demo`, a tam jest `token.txt`. Sparowany telefon dostaje wtedy 401, dopóki nie sparujesz go ponownie. Propozycja: stały `KOTWICA_TOKEN` w `apps/agent/scripts/demo.ts`.

## Przed demo (telefon)

1. Wyczyść stan aplikacji (stary alarm L4 z nocy wraca po starcie):
   ```bash
   D=$(xcrun simctl get_app_container booted com.grimsbybrothers.kotwica data); rm -f "$D/Documents/state/"{escalation,events,monitoring,outbox}.json
   ```
2. Model Tłumacza: `mmlw-e5-small-q8_0.gguf` do `Documents/models/`. W Ustawieniach → Model w telefonie powinno być: „mmlw-e5-small (polski) · Stan: ready”.
3. Po `npm run demo` sparuj telefon ponownie, bo token jest nowy: Ustawienia → Rozłącz → wklej treść QR z panelu. Profil z testu (zgoda Anny, „Ławka przy kawiarni”, zadanie „Wizyta w aptece”) usuniesz przez `rm …/profile.json` albo „Przywróć profil startowy”.
4. Monitoring i symulacja → `t2-zla-strona` → Odtwórz. Alarm włącza się po ~25 s (T2 po 10 min czasu trasy) i jeszcze ≤ 6 s czeka na model.

## Nagranie

Symulator iPhone 16 Pro, `xcrun simctl io … recordVideo`. **Bez dźwięku**, bo `simctl` nie nagrywa audio. Głos aplikacji trzeba pokazać na żywo albo nagrać ekran telefonu z Centrum sterowania.

- `apps/mobile/demo/kotwica-demo-przystanki-3-6-2x.mp4` (w repo): **92 s, przyspieszone 2×, ~1 MB**, do pokazania.
- `recordings/kotwica-demo-przystanki-3-6.mp4`: 192 s, oryginał, 21 MB.

Folder `recordings/` jest wykluczony lokalnie (`.git/info/exclude`), poza gitem.

Ujęcia: poranny check-in z planem dnia → trasa GPX → alarm T2 „Panie Janie, czy pamięta Pan, dokąd Pan idzie?” → „nie wiem, boje sie” → Tłumacz („Rozumiem. Co robimy?”, „Zadzwoń do: Anna” na górze) → telefon → SMS z ulicą, odległością od domu i linkiem → brak sieci („Brak zasięgu — wszystko działa w telefonie”) → „Idę do Ewy” → Nawigator 1756 m (6 ms) → „Jest Pan na miejscu: … domofon numer 12”.

---

# Weryfikacja poprawek B1–B7 (#37, #38) — 6.12, 08:40–08:55

Środowisko jak wyżej: nowy build (`expo prebuild --clean` + `run:ios`, nazwa aplikacji „Wracamy”), czysty stan aplikacji, `npm run demo` (token `wracamy-demo-0612`). Typecheck OK, testy 169/169.

| # | Punkt | Wynik |
|---|---|---|
| 1 | Nazwa pod ikoną „Wracamy”; nagłówek Start „Wracamy” z ikoną domu; „Porozmawiaj z asystentem” mieści się w całości | OK |
| 2 | Parowanie tokenem `wracamy-demo-0612` → sync OK; restart `npm run demo` → sync bez ponownego parowania (bez 401) | OK. Jednorazowo trzeba było sparować telefon na nowo, bo w telefonie był stary, losowy token sprzed B6 |
| 3 | T2 → „nie wiem, boję się” → SMS do Anny: „Wracamy: Jan potrzebuje pomocy… Jest przy ul. Antoniego Malczewskiego. Dom: około 570 metrów, kierunek północ. Położenie: link OSM”, bez ręcznego ustawiania zgody | OK |
| 4 | Nawigator do Ewy: strzałka zgodna z trasą od startu; trasa z parku ma 5 poleceń ze skrętami (wcześniej jedno „Idź chodnikiem, 1415 m”) | OK |
| 5 | Powiadomienia (zadanie, alarm, check-in) mają tytuł „Wracamy” (`notifications.ts`); w `apps/mobile` nie ma już widocznego „Kotwica” | OK |
| 6 | „jutro o 12 apteka” → TAK → sync. Panel bez F5 po ok. 5 s pokazuje „profil v2”, a „Plan na jutro” pokazuje „12:00 Apteka — dodane przez tatę” | OK |
| 7 | Bez F5 „Zatwierdź i nazwij” → serwer v3: zadanie taty jest, Anna ma `shareLocation: true`, „Ławka przy kawiarni” dodana. Telefon po sync ma v3 z nowym miejscem | OK |
| 8 | Edytor profilu w trakcie edycji, w tym czasie `POST /tasks` (v4) → „Zapisz profil” odmawia z komunikatem; „Cofnij zmiany” wczytuje v4 z nowym zadaniem | OK |
| 9 | Dziennik od najnowszych; odpowiedzi z trybu kryzysowego jako „„…” → Tłumacz” | OK |
| 10 | Tytuł karty „Wracamy — panel opiekuna”, logo „wracamy.”, stopka „Wracamy · spokojnie, jesteśmy blisko.”, „RAZEM W DRODZE DO DOMU” | OK |

Poprawki w `apps/mobile`: nie były potrzebne.

Uwagi (bez zmian przed demo):
- **Zegar po trasie GPX.** Po odtworzeniu trasy aplikacja żyje w czasie trasy (pon. 7.12), więc „jutro” znaczy 8.12. Panel pokazuje plan na 7.12, więc takie zadanie nie trafi do „Plan na jutro”. Na demo: przed dodawaniem zadania kliknij w „Monitoring i symulacja” dowolny punkt (np. „Dom”), co przywraca czas rzeczywisty. Ewentualnie dodaj zadanie przed trasą.
- Ikona aplikacji to wciąż domyślna ikona Expo (kosmetyka).
- `POST /tasks` wymaga `createdAt` w każdym zadaniu; telefon je wysyła.
