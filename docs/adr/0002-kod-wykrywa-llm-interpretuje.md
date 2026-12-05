# 0002 — Kod wykrywa, model interpretuje, użytkownik zatwierdza

**Kontekst.** W testach Bielik 4.5B:
- zapisał „czwartek” jako poniedziałek;
- dopisał wymyśloną godzinę wizyty;
- proponował odwołanie zadania przy zwykłym pytaniu;
- podawał zmyślone procenty.

Alarm, który zależy od modelu, może się nie odezwać.

**Decyzja.**
- Wykrywanie zagrożeń (wyzwalacze, drabina eskalacji), daty, odległości i rankingi liczy deterministyczny kod w `packages/core`.
- Model tylko rozumie język i proponuje akcję z zamkniętej listy.
- Kod waliduje (zod + reguły + bramka intencji), a zapis wymaga zgody człowieka.

**Konsekwencje.**
- Każdy błąd z ewaluacji ma test regresji.
- Odpowiedzi są przewidywalne i audytowalne (czarna skrzynka).
- Model może się mylić bez skutków dla bezpieczeństwa: najwyżej pokażemy pełny zestaw opcji.
