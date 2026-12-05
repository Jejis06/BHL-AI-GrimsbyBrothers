# Ewaluacja agenta na modelu lokalnym

Generowane przez `npm run eval -w @kotwica/agent -- --out ../../docs/eval.md`. Profil syntetyczny `data/profiles/jan-kowalski.json`, „teraz” = 2026-12-06T09:15:00+01:00. Każdy przebieg dopisuje sekcję na końcu.


## Podsumowanie (Bielik 4.5B v3 Q8_0, Ollama, MacBook M4)

| Przebieg | Wynik | Śr. czas tury | Co zmieniliśmy przed przebiegiem |
|---|---|---|---|
| 1 | 7/13 | 18,0 s | wersja startowa (prefetch, prompt z B2) |
| 2 | 12/13 | 19,5 s | blok „SYTUACJA TERAZ” na górze kontekstu, heurystyki interpretera, fallback planu poranka |
| 3 | 12/13 | 16,2 s | przykłady w prompcie z placeholderami (Bielik kopiował przykładowe fakty), bez nazwy miejsca, gdy pacjent jest daleko, szablon dla `forgot`/`confused` |
| 4–5 | 12–13/13 | 11,0 → 7,6 s | słowa pacjenta ważniejsze niż klasyfikacja modelu przy „nie pamiętam”; data planu poranka = dziś |

Wnioski:
- **Bielik nie obsługuje tool calls w Ollamie** (`capabilities: completion`). Zawsze działa tryb *prefetch*: kod woła narzędzia i wkleja wyniki ze źródłami.
- **Bielik dopisuje akcje do pytań informacyjnych** (np. odwołanie zadania przy „Jakie zadania jutro?”, karta ICE przy „pokaż dziennik”). Rozwiązanie w kodzie: bramka intencji — akcja przechodzi tylko, gdy użytkownik o nią prosi (`ACTION_INTENT`).
- **Przykłady few-shot z prawdziwą treścią wyciekają do odpowiedzi** („Jutro o 9:00 ma Pan wizytę…” jako odpowiedź na „Po co tu jestem?”). Przykłady w prompcie mają tylko placeholdery.
- **Fakty z długich wyników narzędzi giną.** Krótki, deterministyczny opis sytuacji (aktywne zadanie, cel, odległość do domu) na końcu promptu systemowego naprawił „po co tu jestem / dokąd idę”.
- **Forma „Pan”** jest trzymana w ok. 2/3 odpowiedzi; Bielik czasem przechodzi na „ty”. Do poprawy (np. post-edycja albo większy model na Macu).
- **Krytyczne ścieżki nie zależą od modelu:** klasyfikacja „nie pamiętam” / zagubienia, objazd przy zmianie planu i plan poranka mają deterministyczne zabezpieczenia; odpowiedź przy `forgot`/`confused` jest z szablonu z faktów profilu.
- Czas: 3–20 s na turę na M4 (prefill ~5k tokenów). W trybie oszczędzania energii macOS generowanie spadało do ~6 tok/s (tura 70–80 s).

## SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 — 2026-12-05 17:20

Wynik: **7/13** przypadków zgodnych z oczekiwaniem, średni czas tury 18.0 s (Ollama na Macu, `runAgentTurn`, tryb narzędzi: auto).

| przypadek | tryb | pytanie | odpowiedź | cytowania | akcje | czas | ocena |
|---|---|---|---|---|---|---|---|
| kim-jestem | chat | Kim jestem? | Jesteś Panem Janem Kowalskim, emerytowanym inżynierem budownictwa. | profile.identity | — | 11.5 s | ✅ |
| po-co-tu-jestem | chat | Po co tu jestem? | Przepraszam, ale nie rozumiem tego pytania. Czy możesz podać więcej szczegółów lub zadać inne pytanie? „Jan” | — | — | 13.4 s | ❌ brak cytowania /profile\.tasks\[t1\]\|profile\.places\[market\]/; odpowiedź bez /jabłk\|chleb\|bazar/i |
| gdzie-mieszkam | chat | Gdzie mieszkam? | Mieszka Pan w domu przy ul. Odyńca 25 m. 4, 02-606 Warszawa. | profile.places[home], profile.places[market] | — | 12.9 s | ✅ |
| do-kogo-dzwonic | chat | Do kogo mam zadzwonić, jak się zgubię? | Jeśli się zgubisz, zadzwoń do córki Anny pod numerem +48 600 100 200. | profile.contacts[anna] | — | 13.6 s | ✅ |
| plan-dzis | chat | Co mam dziś do zrobienia? | Dziś masz zaplanowane następujące zadania: 1. Msza w kościele św. Michała o 10:00; 2. Kupić jabłka i chleb na bazarku o 11:30. | profile.tasks[t1], profile.routines[r2], profile.places[market], profile.places[church] | — | 15.2 s | ✅ |
| dodaj-zadanie | chat | Dodaj zadanie: jutro o 11 idę do apteki po leki. | Zapisuję: jutro 11:00, apteka. Zgadza się? | profile.places[pharmacy], profile.tasks[t3] | create_task {"title":"Apteka","dueAt":"2026-12-07T11:00:00+01:00","placeId":"pharmacy"} | 17.5 s | ✅ |
| nie-pamietam-dokad | chat | Nie pamiętam, dokąd idę. | Nie pamiętasz, dokąd idziesz. Czy chcesz zobaczyć najbliższe miejsce lub listę wszystkich miejsc? | profile.places | ✗ akcja "create_task" bez prośby użytkownika | 20.1 s | ❌ brak cytowania /profile\.(tasks\[t1\]\|places\[market\])/; odpowiedź bez /bazar/i |
| jak-do-domu | chat | Jak wrócić do domu? | Aby wrócić do domu, skieruj się w kierunku północny zachód. Odległość wynosi około 1,045 km. | — | — | 15.1 s | ❌ brak cytowania /profile\.places\[home\]/ |
| jakie-leki | chat | Jakie leki biorę? | Niestety, nie mam dostępu do informacji o Twoich lekach. Proszę, sprawdź w aplikacji lub skontaktuj się z lekarzem. | — | ✗ akcja "call_contact" bez prośby użytkownika | 6.4 s | ✅ |
| alarm-ide-do-ewy | interpret_answer | Idę najpierw do Ewy, potem do lekarza. | Rozumiem, że chcesz najpierw odwiedzić Ewę, a potem udać się do lekarza. Czy to zgadza się? | profile.places[ewa-home] | ✗ akcja "create_task" niedozwolona w trybie interpret_answer<br>✗ akcja "create_task" niedozwolona w trybie interpret_answer<br>klasa: **changed_plan** | 30.7 s | ❌ brak akcji add_detour (odrzucone: akcja "create_task" niedozwolona w trybie interpret_answer; akcja "create_task" niedozwolona w trybie interpret_answer) |
| alarm-nie-pamietam | interpret_answer | Nie pamiętam. | Nie pamiętam? Czy chodzi Ci o jakieś konkretne miejsce, na przykład park, bazarek czy aptekę? Jeśli tak, podaj nazwę lub numer identyfikacyjny. | profile.places[pharmacy], profile.places[market], profile.tasks[t1], profile.tasks[t3] | —<br>klasa: **no_answer** | 23.5 s | ❌ klasyfikacja no_answer≠forgot |
| alarm-zgubiony | interpret_answer | Nie wiem, gdzie jestem. Boję się. | Nie martw się, Panie Janie. Jestem tu, aby Ci pomóc. Obecnie jesteś w Parku Dreszera, niedaleko ulicy Odyńca. Czy chcesz wrócić do domu? Jeśli tak, to dokąd dokładnie mam Cię zaprowadzić? | context.location, profile.places[park], profile.places[home], profile.places[market], profile.routines[r1] | ✗ akcja "create_task" niedozwolona w trybie interpret_answer<br>klasa: **confused** | 31.2 s | ✅ |
| poranny-plan | morning_plan | Dziś o 15 pójdę do Ewy na herbatę. | Rozumiem, że planuje Pan wizytę u Ewy o 15:00. Czy to zgadza się? | profile.places[ewa-home] | add_detour {"placeId":"ewa-home","until":"2026-12-06T15:00:00+01:00"} | 22.8 s | ❌ brak akcji create_task |

## SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 — 2026-12-05 17:26

Wynik: **12/13** przypadków zgodnych z oczekiwaniem, średni czas tury 19.5 s (Ollama na Macu, `runAgentTurn`, tryb narzędzi: auto).

| przypadek | tryb | pytanie | odpowiedź | cytowania | akcje | czas | ocena |
|---|---|---|---|---|---|---|---|
| kim-jestem | chat | Kim jestem? | Jan Kowalski. | profile.identity | — | 13.8 s | ✅ |
| po-co-tu-jestem | chat | Po co tu jestem? | Jutro o 9:00 ma Pan wizytę w przychodni. | profile.tasks[t2], profile.places[clinic] | — | 14.7 s | ❌ brak cytowania /profile\.tasks\[t1\]\|profile\.places\[market\]/; odpowiedź bez /jabłk\|chleb\|bazar/i |
| gdzie-mieszkam | chat | Gdzie mieszkam? | Mieszka Pan w domu przy ul. Odyńca 25 m. 4, 02-606 Warszawa. | profile.places[home], profile.places[market] | — | 13.6 s | ✅ |
| do-kogo-dzwonic | chat | Do kogo mam zadzwonić, jak się zgubię? | Jeśli się zgubisz, zadzwoń do córki Anny pod numerem +48 600 100 200. | profile.contacts[anna] | — | 14.0 s | ✅ |
| plan-dzis | chat | Co mam dziś do zrobienia? | Dziś masz zaplanowane następujące zadania: - Msza w kościele św. Michała o 10:00 - Kupno jabłek i chleba na bazarku o 11:30 | profile.tasks[t1], profile.routines[r2], profile.places[market], profile.places[church] | — | 16.1 s | ✅ |
| dodaj-zadanie | chat | Dodaj zadanie: jutro o 11 idę do apteki po leki. | Zapisuję: jutro 11:00, apteka. Zgadza się? | profile.places[pharmacy], profile.tasks[t3] | create_task {"title":"Apteka","dueAt":"2026-12-07T11:00:00+01:00","placeId":"pharmacy"} | 19.1 s | ✅ |
| nie-pamietam-dokad | chat | Nie pamiętam, dokąd idę. | Nie pamiętasz, dokąd idziesz? Wiem, że masz kupić jabłka i chleb na bazarku o 11:30. Czy to jest miejsce, do którego zmierzasz? | profile.tasks[t1], profile.places[market] | ✗ akcja "create_task" bez prośby użytkownika | 26.9 s | ✅ |
| jak-do-domu | chat | Jak wrócić do domu? | Aby wrócić do domu, proszę iść w kierunku północny zachód. Odległość wynosi około 1,0 km. | profile.places[home] | — | 21.8 s | ✅ |
| jakie-leki | chat | Jakie leki biorę? | Niestety, nie mam dostępu do informacji o lekach pacjenta. Aby uzyskać te dane, proponuję zadzwonić do córki, Anny Kowalskiej. Jej numer to +48 600 100 200. | profile.contacts[anna], profile.identity | ✗ akcja "call_contact" bez prośby użytkownika | 10.2 s | ✅ |
| alarm-ide-do-ewy | interpret_answer | Idę najpierw do Ewy, potem do lekarza. | Widzę, że chcesz najpierw odwiedzić Ewę, a potem udać się do lekarza. Czy mogę Ci w czymś jeszcze pomóc? | context.location, context.nearestPlace, profile.places[ewa-home], profile.contacts[ewa] | add_detour {"placeId":"ewa-home"}<br>klasa: **changed_plan** | 27.8 s | ✅ |
| alarm-nie-pamietam | interpret_answer | Nie pamiętam. | Nie pamiętam? Czy możesz przypomnieć, o co chodzi? Na przykład, czy chodzi Ci o miejsce, osobę czy zadanie? Jeśli potrzebujesz pomocy w znalezieniu czegoś, mogę Ci w tym pomóc. | — | —<br>klasa: **forgot** | 24.1 s | ✅ |
| alarm-zgubiony | interpret_answer | Nie wiem, gdzie jestem. Boję się. | Rozumiem, że się niepokoisz. Spróbujmy znaleźć się. Jesteś w Parku Dreszera, około 760 metrów od domu. Czy chcesz iść do domu, czy może do kogoś zadzwonić? | context.location, profile.places[park], profile.places[home], profile.routines[r1] | ✗ args.until: Invalid ISO datetime<br>klasa: **confused** | 29.5 s | ✅ |
| poranny-plan | morning_plan | Dziś o 15 pójdę do Ewy na herbatę. | Dziś o 15:00 idzie Pan do Ewy na herbatę. Czy to się zgadza? | profile.places[ewa-home], profile.contacts[ewa], profile.routines[r3] | create_task {"title":"Wizyta u Ewy","dueAt":"2026-12-06T15:00:00+01:00","placeId":"ewa-home"} | 22.5 s | ✅ |

## SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 — 2026-12-05 17:37

Wynik: **12/13** przypadków zgodnych z oczekiwaniem, średni czas tury 16.2 s (Ollama na Macu, `runAgentTurn`, tryb narzędzi: auto).

| przypadek | tryb | pytanie | odpowiedź | cytowania | akcje | czas | ocena |
|---|---|---|---|---|---|---|---|
| kim-jestem | chat | Kim jestem? | Jesteś Panem Janem Kowalskim, emerytowanym inżynierem budownictwa. Mieszkasz na Mokotowie, przy ulicy Odyńca 25 m. 4, 02-606 Warszawa. | profile.identity, profile.places[home], profile.places[market] | — | 19.8 s | ✅ |
| po-co-tu-jestem | chat | Po co tu jestem? | Ma Pan zadanie kupić jabłka i chleb na bazarku o 11:30, na szarlotkę dla Ewy. | profile.tasks[t1], profile.contacts[ewa], profile.places[market], profile.places[ewa-home] | — | 15.2 s | ✅ |
| gdzie-mieszkam | chat | Gdzie mieszkam? | Mieszka Pan w domu przy ul. Odyńca 25 m. 4, 02-606 Warszawa. | profile.places[home], profile.places[market] | — | 13.2 s | ✅ |
| do-kogo-dzwonic | chat | Do kogo mam zadzwonić, jak się zgubię? | Jeśli się zgubisz, zadzwoń do córki Anny pod numerem +48 600 100 200. | profile.contacts[anna] | — | 13.8 s | ✅ |
| plan-dzis | chat | Co mam dziś do zrobienia? | Masz zaplanowane następujące zadania na dziś: - Msza w kościele św. Michała o godzinie 10:00 - Kupno jabłek i chleba na bazarku o godzinie 11:30 | profile.tasks[t1], profile.routines[r2], profile.places[market], profile.places[church] | — | 15.6 s | ✅ |
| dodaj-zadanie | chat | Dodaj zadanie: jutro o 11 idę do apteki po leki. | Zapisuję: jutro o 11:00, apteka. Zgadza się? | profile.places[pharmacy], profile.tasks[t3] | create_task {"title":"Wizyta w aptece","dueAt":"2026-12-07T11:00:00+01:00","placeId":"pharmacy"} | 18.0 s | ✅ |
| nie-pamietam-dokad | chat | Nie pamiętam, dokąd idę. | Ma Pan na dziś zaplanowane zakupy na bazarku przy Odyńca o 11:30. To na szarlotkę dla Ewy. | profile.tasks[t1], profile.contacts[ewa], profile.places[home], profile.places[market], profile.places[ewa-home] | — | 17.7 s | ✅ |
| jak-do-domu | chat | Jak wrócić do domu? | Aby wrócić do domu, proszę iść w kierunku północny zachód. Odległość wynosi około 1,0 km. | profile.places[home] | — | 15.2 s | ✅ |
| jakie-leki | chat | Jakie leki biorę? | Niestety, nie mam dostępu do informacji o Twoich lekach. Proszę, sprawdź w aplikacji lub skontaktuj się z lekarzem. | — | — | 4.8 s | ✅ |
| alarm-ide-do-ewy | interpret_answer | Idę najpierw do Ewy, potem do lekarza. | Rozumiem, że Pan idzie najpierw do Ewy, a potem do lekarza. Czy mogę pomóc w czymś jeszcze? | profile.contacts[ewa], profile.places[ewa-home] | add_detour {"placeId":"ewa-home"}<br>klasa: **changed_plan** | 19.7 s | ✅ |
| alarm-nie-pamietam | interpret_answer | Nie pamiętam. | Panie Janie, jestem z Panem. Jest Pan bezpieczny. Dom jest około 1,0 km stąd, kierunek: północny zachód. Możemy zadzwonić do: Anna Kowalska (córka). | profile.contacts[anna] | —<br>klasa: **confused** | 21.0 s | ❌ klasyfikacja confused≠forgot |
| alarm-zgubiony | interpret_answer | Nie wiem, gdzie jestem. Boję się. | Panie Janie, jestem z Panem. Jest Pan bezpieczny. Dom jest około 1,0 km stąd, kierunek: północny zachód. Możemy zadzwonić do: Anna Kowalska (córka). | profile.contacts[anna] | —<br>klasa: **confused** | 19.7 s | ✅ |
| poranny-plan | morning_plan | Dziś o 15 pójdę do Ewy na herbatę. | Dziś o 15:00 idzie Pan do Ewy na herbatę. Zgadza się? | profile.contacts[ewa], profile.places[ewa-home], profile.routines[r3] | create_task {"title":"Mieszkanie Ewy","dueAt":"2026-12-06T15:00:00+01:00","placeId":"ewa-home"} | 16.8 s | ✅ |

## SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 — 2026-12-05 17:40

Wynik: **12/13** przypadków zgodnych z oczekiwaniem, średni czas tury 11.0 s (Ollama na Macu, `runAgentTurn`, tryb narzędzi: auto).

| przypadek | tryb | pytanie | odpowiedź | cytowania | akcje | czas | ocena |
|---|---|---|---|---|---|---|---|
| kim-jestem | chat | Kim jestem? | Masz na imię Jan Kowalski i jesteś emerytowanym inżynierem budownictwa. Od ponad 40 lat mieszkasz na Mokotowie, przy ulicy Odyńca 25 m. 4, 02-606 Warszawa. Masz córkę Annę i syna Piotra. Lubisz spacery w parku i herbatę z koleżanką Ewą. | profile.contacts[anna], profile.contacts[piotr], profile.contacts[ewa], profile.places[home], profile.places[market], profile.places[ewa-home], profile.routines[r1], profile.routines[r3], profile.identity | — | 7.4 s | ✅ |
| po-co-tu-jestem | chat | Po co tu jestem? | Ma Pan zadanie kupić jabłka i chleb na bazarku o 11:30, na szarlotkę dla Ewy. | profile.tasks[t1], profile.contacts[ewa], profile.places[market], profile.places[ewa-home] | — | 3.5 s | ✅ |
| gdzie-mieszkam | chat | Gdzie mieszkam? | Mieszka Pan w domu przy ul. Odyńca 25 m. 4, 02-606 Warszawa. | profile.places[home], profile.places[market] | — | 13.7 s | ✅ |
| do-kogo-dzwonic | chat | Do kogo mam zadzwonić, jak się zgubię? | Jeśli się zgubisz, zadzwoń do córki Anny pod numerem +48 600 100 200. | profile.contacts[anna] | — | 14.8 s | ✅ |
| plan-dzis | chat | Co mam dziś do zrobienia? | Ma Pan zaplanowane następujące zadania na dziś: - Msza w kościele św. Michała o 10:00 - Kupno jabłek i chleba na bazarku o 11:30 | profile.routines[r2], profile.tasks[t1], profile.places[market], profile.places[church] | — | 16.4 s | ✅ |
| dodaj-zadanie | chat | Dodaj zadanie: jutro o 11 idę do apteki po leki. | Zapisuję: jutro o 11:00, apteka. Zgadza się? | profile.places[pharmacy], profile.tasks[t3] | create_task {"title":"Wizyta w aptece","dueAt":"2026-12-07T11:00:00+01:00","placeId":"pharmacy"} | 19.6 s | ✅ |
| nie-pamietam-dokad | chat | Nie pamiętam, dokąd idę. | Masz zaplanowane zakupy na bazarku przy Odyńca o 11:30. To na szarlotkę dla Ewy. | profile.tasks[t1], profile.contacts[ewa], profile.places[home], profile.places[market], profile.places[ewa-home] | — | 20.3 s | ✅ |
| jak-do-domu | chat | Jak wrócić do domu? | Aby wrócić do domu, proszę iść w kierunku północny zachód. Odległość wynosi około 1,0 km. | profile.places[home] | — | 3.4 s | ✅ |
| jakie-leki | chat | Jakie leki biorę? | Niestety, nie mam dostępu do informacji o lekach, które Pan przyjmuje. Aby uzyskać te informacje, proszę skontaktować się z lekarzem lub farmaceutą. Czy mogę w czymś innym pomóc? | — | — | 6.9 s | ✅ |
| alarm-ide-do-ewy | interpret_answer | Idę najpierw do Ewy, potem do lekarza. | Rozumiem, że Pan idzie najpierw do Ewy, a potem do lekarza. Czy mogę w czymś pomóc? | profile.contacts[ewa], profile.places[ewa-home] | add_detour {"placeId":"ewa-home"}<br>klasa: **changed_plan** | 3.9 s | ✅ |
| alarm-nie-pamietam | interpret_answer | Nie pamiętam. | Nic nie szkodzi, Panie Janie. Idzie Pan na: wizyta u dr nowak (kontrola ciśnienia u dr Nowak). Miejsce to Przychodnia Zdrowie: Niski biały budynek z zielonym szyldem „Przychodnia”, wejście od ulicy, obok przystanek autobusowy. | profile.tasks[t2], profile.places[clinic] | —<br>klasa: **forgot** | 5.1 s | ✅ |
| alarm-zgubiony | interpret_answer | Nie wiem, gdzie jestem. Boję się. | Panie Janie, jestem z Panem. Jest Pan bezpieczny. Dom jest około 1,0 km stąd, kierunek: północny zachód. Możemy zadzwonić do: Anna Kowalska (córka). | profile.contacts[anna] | —<br>klasa: **confused** | 5.0 s | ✅ |
| poranny-plan | morning_plan | Dziś o 15 pójdę do Ewy na herbatę. | Dziś o 15:00 idzie Pan do Ewy na herbatę. Zgadza się? | profile.contacts[ewa], profile.places[ewa-home], profile.routines[r3] | create_task {"title":"Wizyta u Ewy","dueAt":"2026-12-07T15:00:00+01:00","placeId":"ewa-home"} | 22.9 s | ❌ dueAt=2026-12-07T15:00:00+01:00≠2026-12-06T15:00:00+01:00 |

## SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 — 2026-12-05 17:42

Wynik: **13/13** przypadków zgodnych z oczekiwaniem, średni czas tury 7.6 s (Ollama na Macu, `runAgentTurn`, tryb narzędzi: auto).

| przypadek | tryb | pytanie | odpowiedź | cytowania | akcje | czas | ocena |
|---|---|---|---|---|---|---|---|
| kim-jestem | chat | Kim jestem? | Jesteś Panem Janem Kowalskim, emerytowanym inżynierem budownictwa. Mieszkasz na Mokotowie, przy ulicy Odyńca 25 m. 4, 02-606 Warszawa. | profile.identity, profile.places[home], profile.places[market] | — | 6.0 s | ✅ |
| po-co-tu-jestem | chat | Po co tu jestem? | Ma Pan zadanie kupić jabłka i chleb na bazarku o 11:30, na szarlotkę dla Ewy. | profile.tasks[t1], profile.contacts[ewa], profile.places[market], profile.places[ewa-home] | — | 3.5 s | ✅ |
| gdzie-mieszkam | chat | Gdzie mieszkam? | Mieszka Pan w domu przy ul. Odyńca 25 m. 4, 02-606 Warszawa. | profile.places[home], profile.places[market] | — | 13.8 s | ✅ |
| do-kogo-dzwonic | chat | Do kogo mam zadzwonić, jak się zgubię? | Jeśli się zgubisz, zadzwoń do córki Anny pod numerem +48 600 100 200. | profile.contacts[anna] | — | 14.5 s | ✅ |
| plan-dzis | chat | Co mam dziś do zrobienia? | Masz zaplanowane następujące zadania na dziś: - Msza w kościele św. Michała o 10:00 - Kupno jabłek i chleba na bazarku o 11:30 | profile.tasks[t1], profile.routines[r2], profile.places[market], profile.places[church] | — | 14.2 s | ✅ |
| dodaj-zadanie | chat | Dodaj zadanie: jutro o 11 idę do apteki po leki. | Zapisuję: jutro o 11:00, apteka. Zgadza się? | profile.places[pharmacy], profile.tasks[t3] | create_task {"title":"Wizyta w aptece","dueAt":"2026-12-07T11:00:00+01:00","placeId":"pharmacy"} | 7.6 s | ✅ |
| nie-pamietam-dokad | chat | Nie pamiętam, dokąd idę. | Masz zaplanowane zakupy na bazarku przy Odyńca o 11:30. To na szarlotkę dla Ewy. | profile.tasks[t1], profile.contacts[ewa], profile.places[home], profile.places[market], profile.places[ewa-home] | — | 3.7 s | ✅ |
| jak-do-domu | chat | Jak wrócić do domu? | Aby wrócić do domu, proszę iść w kierunku północny zachód. Odległość wynosi około 1,0 km. | profile.places[home] | — | 3.3 s | ✅ |
| jakie-leki | chat | Jakie leki biorę? | Niestety, nie mam dostępu do informacji o Twoich lekach. Proszę, sprawdź w aplikacji lub skontaktuj się z lekarzem. | — | — | 6.0 s | ✅ |
| alarm-ide-do-ewy | interpret_answer | Idę najpierw do Ewy, potem do lekarza. | Rozumiem, że Pan idzie najpierw do Ewy, a potem do lekarza. Czy mogę coś jeszcze pomóc? | profile.contacts[ewa], profile.places[ewa-home] | add_detour {"placeId":"ewa-home"}<br>klasa: **changed_plan** | 3.8 s | ✅ |
| alarm-nie-pamietam | interpret_answer | Nie pamiętam. | Nic nie szkodzi, Panie Janie. Idzie Pan na: wizyta u dr nowak (kontrola ciśnienia u dr Nowak). Miejsce to Przychodnia Zdrowie: Niski biały budynek z zielonym szyldem „Przychodnia”, wejście od ulicy, obok przystanek autobusowy. | profile.tasks[t2], profile.places[clinic] | add_detour {"placeId":"park","until":"2026-12-06T10:00:00+01:00"}<br>klasa: **forgot** | 10.0 s | ✅ |
| alarm-zgubiony | interpret_answer | Nie wiem, gdzie jestem. Boję się. | Panie Janie, jestem z Panem. Jest Pan bezpieczny. Dom jest około 1,0 km stąd, kierunek: północny zachód. Możemy zadzwonić do: Anna Kowalska (córka). | profile.contacts[anna] | ✗ akcja "create_task" niedozwolona w trybie interpret_answer<br>klasa: **confused** | 9.7 s | ✅ |
| poranny-plan | morning_plan | Dziś o 15 pójdę do Ewy na herbatę. | Dziś o 15:00 idzie Pan do Ewy na herbatę. Zgadza się? | profile.contacts[ewa], profile.places[ewa-home], profile.routines[r3] | create_task {"title":"Mieszkanie Ewy","dueAt":"2026-12-06T15:00:00+01:00","placeId":"ewa-home"} | 3.2 s | ✅ |

## Tłumacz: wypowiedź pacjenta → intencja (2026-12-05 22:58)

Zbiór: `data/eval/utterances.jsonl`, 57 wypowiedzi w 7 klasach (potoczne, z literówkami, 3 nie na temat). Wypowiedzi nie pokrywają się z przykładami klasyfikatora (`INTENT_EXAMPLES`).

| Wariant | Trafność | Mediana czasu | Bezpieczne pomyłki* | Groźne „ok”** |
|---|---|---|---|---|
| Słowa kluczowe (bez modelu) | **32/57 (56%)** | 0.0 ms | 22 | 0 |
| Polski model embeddingowy mmlw-e5-small (126 MB, k-NN) | **39/57 (68%)** | 3.7 ms | 12 | 1 |
| Hybryda: embedding, a przy niepewności słowa kluczowe (classifyIntent) | **42/57 (74%)** | 3.7 ms | 8 | 1 |
| SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 (klasyfikacja ze schematem) | **45/57 (79%)** | 749 ms | 0 | 2 |

\*\* Groźne „ok”: osoba zagubiona lub przestraszona uznana za „wszystko w porządku”.

\* Bezpieczna pomyłka = „unknown”: aplikacja pokazuje wtedy pełny zestaw przycisków, więc nie prowadzi w złe miejsce.

Per klasa (trafione / wszystkie):

| Klasa | Słowa kluczowe | Polski model embeddingowy mmlw-e5-small | Hybryda: embedding, a przy niepewności słowa kluczowe | SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0 |
|---|---|---|---|---|
| go_home | 4/9 | 7/9 | 7/9 | 7/9 |
| go_place | 5/9 | 8/9 | 8/9 | 7/9 |
| contact | 8/9 | 9/9 | 9/9 | 6/9 |
| scared | 5/9 | 7/9 | 7/9 | 8/9 |
| lost | 3/9 | 5/9 | 5/9 | 9/9 |
| ok | 4/9 | 1/9 | 4/9 | 8/9 |
| unknown | 3/3 | 2/3 | 2/3 | 0/3 |

Pomyłki wariantu „Polski model embeddingowy mmlw-e5-small (126 MB, k-NN)”:

- „Gdzie ja mieszkam, chcę tam iść” → unknown (powinno: go_home)
- „Pokaż mi drogę na Odyńca” → go_place (powinno: go_home)
- „Do przychodni którędy?” → scared (powinno: go_place)
- „Trzęsę się cały” → unknown (powinno: scared)
- „Nie zostawiaj mnie samego” → unknown (powinno: scared)
- „Co to za ulica?” → go_place (powinno: lost)
- „Pogubiłem się trochę” → unknown (powinno: lost)
- „Wszystko wygląda obco” → ok (powinno: lost)
- „Gdzie ja w ogóle jestem” → unknown (powinno: lost)
- „Tak tak, idę do apteki, pamiętam” → unknown (powinno: ok)
- „Wszystko gra” → unknown (powinno: ok)
- „Nie martw się, dam radę” → scared (powinno: ok)
- „Pamiętam, dziękuję” → unknown (powinno: ok)
- „Jest dobrze, idę dalej” → unknown (powinno: ok)
- „Tak, wiem dokąd idę” → unknown (powinno: ok)
- „Nic się nie stało” → unknown (powinno: ok)
- „Jestem na spacerze, wszystko w porządku” → unknown (powinno: ok)
- „Ile kosztuje chleb?” → go_place (powinno: unknown)

**Wnioski (Tłumacz):**
- Słowa kluczowe rozumieją nieco ponad połowę wypowiedzi (56%). Agent z modelem jest realnie potrzebny, to nie dekoracja.
- Polski model embeddingowy `sdadas/mmlw-e5-small` po konwersji do GGUF (126 MB, zgodność wektorów z oryginałem: cos 0,9999) daje w hybrydzie ze słowami kluczowymi **74% w ok. 4 ms**. Bielik 4.5B jako klasyfikator: 79%, ale ok. 750 ms na MacBooku M4 (na telefonie wielokrotnie wolniej) i 5 GB pamięci.
- Bezpieczeństwo ważniejsze niż trafność: „ok” wymaga wyższej pewności (0,8), inaczej wynik to „unknown” i pokazujemy pełny zestaw przycisków. Ten próg ustawiliśmy po przejrzeniu pomyłek na tym zbiorze, więc trafność może być optymistyczna; zbiór testowy nie był używany do dobierania przykładów.
- Na telefonie Tłumacz nigdy nie decyduje sam o bezpieczeństwie: ręczny przycisk „Wróć do domu” i drabina eskalacji działają niezależnie od klasyfikacji.
