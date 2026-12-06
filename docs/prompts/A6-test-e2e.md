# Prompt A6 — test całości: telefon w symulatorze + laptop opiekunki + nagranie

Wklej całość agentowi osoby A (Mobile), na Macu z Xcode.

```
Przeczytaj CLAUDE.md, docs/DEMO.md i docs/sync-api.md. Jesteś Osobą A (Mobile). Zrób `git checkout main && git pull && npm install` z roota. Prezentacja jest dziś przed 11:45, zamrożenie funkcji ok. 9:00 — priorytetem jest, żeby demo działało, nie nowe funkcje.

Cel: przetestować cały system tak, jak zobaczy go jury, naprawić błędy w apps/mobile i nagrać film zapasowy. Poprawiasz TYLKO apps/mobile. Jeśli błąd jest w packages/core, apps/agent albo apps/panel — nie poprawiaj go sam: opisz dokładnie (kroki, oczekiwane vs faktyczne, log) w raporcie dla Osoby B i idź dalej.

## Krok 0 — przygotowanie (10 min)
1. Model decyzyjny Tłumacza: plik `mmlw-e5-small-q8_0.gguf` (126 MB) dostaniesz od Osoby B (AirDrop) — albo wygeneruj go: `bash apps/agent/scripts/convert-embedding-model.sh ./emb-work` (potrzebuje uv i `brew install llama.cpp`). Wgraj go do symulatora tak, jak opisuje apps/mobile/HANDOFF.md (Documents/models/, rozmiar co do bajta). Sprawdź w aplikacji, że Tłumacz używa modelu (metoda „embedding”, nie „keywords”).
2. Ollama z Bielikiem nie jest potrzebna do telefonu, ale potrzebna do czatu w panelu: `ollama list` → `SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0`. Tryb oszczędzania energii macOS wyłączony.
3. Uruchom laptop opiekunki: `npm run demo` (serwer synchronizacji na :8787 + panel http://127.0.0.1:5173, „teraz” = niedziela 6.12, 10:40, świeży stan z 14 dniami historii).
4. Zbuduj i uruchom aplikację w symulatorze (`npm run ios`), nadaj uprawnienia lokalizacji (`xcrun simctl privacy booted grant location-always com.grimsbybrothers.kotwica`).

## Krok 1 — telefon sam (przystanki 3–6 z docs/DEMO.md)
Przejdź i przy każdym punkcie zanotuj OK / BŁĄD:
1. Ekran Start: imię, „Działa bez internetu”, bieżące zadanie, duże kafelki, stały pasek „Wróć do domu” i „Karta ICE”.
2. Monitoring (DEV) → odtwórz trasę `t2-zla-strona` (aktywne zadanie: wizyta u dr Nowak). Oczekiwane: po ok. 10 min czasu trasy alarm T2, telefon sam pyta głosem „Panie Janie, czy pamięta Pan, dokąd Pan idzie?”.
3. Odpowiedź „nie wiem, boję się” (wpisz albo gotowy zwrot). Oczekiwane: uspokojenie + 2–4 duże przyciski, przy zasięgu na górze „Zadzwoń do: Anna”. W dzienniku zdarzenia `intent_classified` (intent scared, metoda embedding), `crisis_options_shown`.
4. „Wyślij SMS do Anny”: gotowa treść z ulicą i odległością od domu (położenie tylko, jeśli kontakt ma `shareLocation: true` w profilu — sprawdź oba przypadki), w symulatorze otwiera się kompozytor SMS. Zdarzenie `contact_drafted`.
5. Przełącz na brak sieci. Oczekiwane: na górze nawigacja („Idę do: Mieszkanie Ewy” po „idę do Ewy”), SMS trafia do kolejki z komunikatem, że wyjdzie po powrocie sieci; po przywróceniu sieci kolejka się opróżnia.
6. Nawigator do Ewy: trasa po ulicach (nie linia prosta), jedno duże polecenie na raz, strzałka, metry i minuty; zejście z trasy → przeliczenie; na miejscu „Jest Pan na miejscu: kamienica z czerwonej cegły, domofon 12”. Zdarzenia `route_started`, `route_arrived`.
7. Karta ICE: dane, leki, alergia, grupa krwi, „Zadzwoń”, „Przeczytaj na głos”.
8. Wariant „Pamiętam” na alarm → wyciszenie, bez fałszywej eskalacji. Wariant brak odpowiedzi → drabina do karty ICE.

## Krok 2 — telefon + laptop razem (najważniejsze, jeszcze nigdy nie testowane)
1. W panelu zakładka „Parowanie telefonu” → skopiuj treść QR (JSON z url i token). W aplikacji Ustawienia → Parowanie → wklej. Symulator widzi Maca (localhost i adres LAN).
2. Wymuś synchronizację (albo poczekaj na automatyczną). Oczekiwane w aplikacji: status „ostatnia synchronizacja: …”.
3. W panelu „Dziennik zdarzeń” (odznacz „ukryj zdarzenia techniczne”, żeby zobaczyć też próbki lokalizacji): muszą pojawić się zdarzenia z telefonu z kroku 1 — „Tłumacz: intencja”, „Tłumacz: przyciski”, „Łącznik: wiadomość”, „Nawigator: start / na miejscu”, „lokalizacja”. Sprawdź też ręcznie: `curl -s -H "Authorization: Bearer <token>" http://127.0.0.1:8787/events | head -c 2000`.
4. Dodaj na telefonie zadanie na jutro (np. „Dodaj: jutro o 12 apteka” → potwierdź TAK). Po synchronizacji panel „Plan na jutro” pokazuje je z oznaczeniem „dodane przez tatę”.
5. W panelu zatwierdź nowe miejsce („Zatwierdź i nazwij”) → po synchronizacji telefon pobiera profil (wyższa wersja) i Nawigator może prowadzić do tego miejsca.
6. Błędy synchronizacji (401, zły format zdarzeń, duplikaty, nic nie przychodzi) — popraw po stronie telefonu; jeśli serwer odrzuca poprawne dane, zapisz odpowiedź serwera dla Osoby B.

## Krok 3 — nagranie zapasowe (przystanki 3–6, 60–90 s)
Najlepiej na prawdziwym iPhonie (dev build z Xcode, darmowe Apple ID), inaczej symulator:
- tryb samolotowy widoczny na pasku statusu przez cały film (na symulatorze: wyłącz Wi-Fi Maca albo pokaż status „Działa bez internetu”),
- dźwięk włączony (głos aplikacji pytający pana Jana),
- trasa GPX w trybie DEV przyspieszona, ujęcia: alarm → „nie wiem, boję się” → przyciski → SMS → brak sieci → Nawigator → na miejscu,
- nagrywanie ekranu z Centrum sterowania (iPhone) albo `xcrun simctl io booted recordVideo demo.mp4` (symulator).
Zapisz film w repo poza gitem albo prześlij zespołowi (plik nie do commita, jeśli > 20 MB).

## Krok 4 — raport (wklej w PR albo do zespołu)
- tabela: każdy punkt kroków 1–2 → OK / BŁĄD / naprawione (z numerem commita),
- czas klasyfikacji Tłumacza na symulatorze/telefonie (ms) i czas liczenia trasy — do slajdu z liczbami,
- lista błędów poza apps/mobile dla Osoby B (kroki, oczekiwane, faktyczne),
- gdzie jest nagranie.

Poprawki: małe commity (Conventional Commits), `npm run typecheck` i `npm test` z roota przed push, PR do main, merge po zielonym CI.
```
