# 0001 — Wszystko lokalnie, bez chmury

**Kontekst.** Dane pacjenta (gdzie bywa, co robi, choroby, leki) są skrajnie wrażliwe. Projekt ma działać w blackoucie, gdy nie ma internetu ani chmurowych API. Pierwsza wersja miała Gemini jako awaryjny provider na danych syntetycznych.

**Decyzja.** Żadnych usług chmurowych.
- Na telefonie: Bielik (GGUF, llama.rn) i polski model embeddingowy (126 MB).
- U opiekuna: Bielik 4.5B przez Ollamę.
- Gemini usunięty z kodu, konfiguracji i dokumentacji.

**Konsekwencje.**
- Jakość ogranicza mały model, co kompensujemy kodem (ADR 0002, 0006).
- Pitch o prywatności jest spójny: dane nie opuszczają domu.
- `LLMProvider` zostaje interfejsem, więc mocniejszy model lokalny podłączamy bez zmian w agentach.
