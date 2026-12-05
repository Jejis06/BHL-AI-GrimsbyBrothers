# Ewaluacja agenta na modelu lokalnym

Generowane przez `npm run eval -w @kotwica/agent -- --out ../../docs/eval.md`. Profil syntetyczny `data/profiles/jan-kowalski.json`, „teraz” = 2026-12-06T09:15:00+01:00. Każdy przebieg dopisuje sekcję na końcu.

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
