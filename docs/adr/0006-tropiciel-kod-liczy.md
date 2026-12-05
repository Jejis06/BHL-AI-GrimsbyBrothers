# 0006 — Tropiciel: ranking liczy kod, model tylko pisze

**Kontekst.** Przy pytaniu „gdzie może być tata?” Bielik podał procenty, których program nie policzył (70% zamiast 36%).

**Decyzja.**
- Ranking (`rankLikelyLocations`) liczy kod z kilku sygnałów:
  - plan dnia (bliskość w czasie),
  - nawyki (dzień i godzina),
  - statystyki miejsc wykrytych z historii (`learnPlaces`),
  - ostatnia znana pozycja i zasięg pieszo.
- Dom nie dostaje bonusu z historii, bo szukamy go dlatego, że go tam nie ma.
- Model dostaje gotowy ranking i pisze brief. Jeśli liczby w odpowiedzi nie zgadzają się z rankingiem, odpowiedź jest budowana z rankingu (`percentagesMatch`).
- Raport dla policji wypełnia kod z profilu.

**Konsekwencje.**
- Liczby na ekranie opiekuna zawsze mają źródło.
- Model poprawia tylko język.
