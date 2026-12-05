# 0003 — Tłumacz na polskim modelu embeddingowym

**Kontekst.** W kryzysie pacjent mówi swobodnie („nie wiem, boję się”, „chyba szedłem do Ewy”). Słowa kluczowe rozumieją 56% takich wypowiedzi. Generatywny Bielik na telefonie jest wolny i potrafi „odbijać” pytanie.

**Decyzja.** Klasyfikacja intencji modelem embeddingowym `sdadas/mmlw-e5-small`:
- polski, Apache-2.0, skonwertowany do GGUF Q8_0 (126 MB);
- zgodność wektorów z oryginałem: cos 0,9999;
- klasyfikacja k-NN po przykładowych zdaniach, z progiem pewności;
- fallback na słowa kluczowe;
- wyższy próg dla „ok”, bo pomyłka „ok” u zagubionej osoby jest groźna.

Model nie generuje tekstu, więc nie może zmyślić faktów.

**Wynik** ([eval.md](../eval.md)), 57 wypowiedzi: hybryda 74% w ~4 ms. Bielik 4.5B jako klasyfikator: 79% w ~750 ms na Macu.

**Konsekwencje.**
- Jeden runtime (llama.rn) dla czatu i klasyfikacji.
- Mały plik i milisekundowe opóźnienie.
- Opcje do kliknięcia zawsze buduje kod.
