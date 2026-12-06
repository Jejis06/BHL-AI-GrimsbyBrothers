# Prompt A5 — telefon: tryb kryzysowy (pivot)

Wklej całość agentowi osoby A (Mobile).

```
Przeczytaj CLAUDE.md, docs/SPEC.md i ten prompt. Jesteś Osobą A (Mobile), pracujesz TYLKO w apps/mobile. Zrób `git checkout main && git pull`, potem `npm install` z roota.

## Co się zmieniło (pivot, uzgodnione w zespole)
Wracamy pomaga w blackoucie po obu stronach: pacjent bezpiecznie wraca do domu, a opiekunka wie, gdzie go szukać. Wszystko lokalnie, dane są wrażliwe. Gemini usuwamy z projektu całkowicie.

Na telefonie działa 4 agentów. Logika jest już w @kotwica/core (PR #15, czyste funkcje z testami). Ty robisz UI i adaptery:
- Strażnik: jak dziś (A3/A4).
- Tłumacz (core: src/interpreter): wypowiedź → intencja → 2–4 klikane opcje.
- Nawigator (core: src/navigator): trasa piesza po ulicach offline (A* po grafie OSM).
- Łącznik (core: src/liaison): kogo powiadomić i jaki SMS.

Nie zmieniaj packages/core. Jeśli czegoś brakuje w core, napisz do Osoby B (albo minimalny osobny PR tylko z tą zmianą, zgodnie z CLAUDE.md).

## Zadania (kolejność = priorytet, zamrożenie funkcji ok. 8:00)

1. **Usuń Gemini** z apps/mobile: src/llm/chatProvider.ts, src/screens/SettingsScreen.tsx, src/store/appStore.ts (setGeminiKey/getGeminiKey, pola ustawień). Providery zostają: local (llama.rn), ollama-lan, mock.

2. **Ekran trybu kryzysowego** (src/crisis/CrisisScreen.tsx). Wejście: alarm L1+ z drabiny (AlarmPanel) albo duży przycisk „Pomóż mi” na ekranie głównym.
   - Pole tekstowe + 4–6 gotowych zwrotów do kliknięcia („Nie wiem, gdzie jestem”, „Boję się”, „Chcę do domu”, „Zadzwoń do córki”, „Idę do Ewy”).
   - Klasyfikacja: `EmbeddingIntentClassifier` z core z adapterem `EmbeddingProvider` na llama.rn (punkt 3). Jeśli model embeddingowy nie jest gotowy, użyj `classifyIntentKeywords` (zawsze działa).
   - Opcje: `buildCrisisOptions({ profile, context, intent, network })`. `network` z expo-network (już masz src/monitoring/network.ts).
   - Pokaż 2–4 DUŻE przyciski (fontScale z profilu, wysoki kontrast) i przeczytaj je TTS-em. Ręczny przycisk „Wróć do domu” jest ZAWSZE widoczny, niezależnie od modelu.
   - Akcje opcji: navigate → ekran Nawigatora; call → `tel:`; sms → Łącznik (punkt 5); ice → istniejąca karta ICE; calm → spokojny komunikat TTS + karta ICE.
   - Dziennik (createEvent z core): `intent_classified` {intent, method, confidence, latencyMs}, `crisis_options_shown` {options: id[]}, `crisis_option_chosen` {optionId}.

3. **Adapter EmbeddingProvider na llama.rn** (src/llm/embeddingProvider.ts).
   - Osobny kontekst: `initLlama({ model, embedding: true, pooling_type: 'cls', n_ctx: 512 })`, a `embed(texts)` woła `context.embedding(text)` dla każdego tekstu.
   - Model: polski `mmlw-e5-small` w GGUF (Osoba B go konwertuje i poda URL/plik).
   - Do tego czasu: `TwinSunsLLC/multilingual-e5-small-gguf` (Q8_0, ok. 132 MB) z Hugging Face. Dopisz go do src/llm/models.ts jako model typu embedding i pobieraj tak jak modele czatu.
   - Prefiks "query: " dodaje już klasyfikator z core.
   - Zmierz czas klasyfikacji na telefonie/symulatorze i pokaż go na ekranie testowym.

4. **Ekran Nawigatora** (src/crisis/NavigatorScreen.tsx).
   - Graf ulic: `data/osm/mokotow.graph.json` (Osoba B dodaje go w osobnym PR w ciągu ok. 1 h; format: `StreetGraphFile` z core). Importuj JSON jak profil, `loadStreetGraph(file)` raz przy starcie (singleton).
   - Trasa: `routeTo(graph, here, place, place.name)`. Prowadź tylko do domu i miejsc z `navigablePlaces(profile)`.
   - Mapa: zainstaluj `react-native-svg` (npx expo install react-native-svg). Rysuj ulice z grafu jako cienkie linie (tylko krawędzie w okolicy trasy, żeby było szybko), trasę jako grubą bursztynową linię #F2A541, pozycję pacjenta jako kropkę, cel jako pinezkę. Projekcja: proste przeliczenie lat/lng na piksele w obrębie bbox trasy (równoodległościowa, cos(lat) dla lng).
   - Nad mapą: duże polecenie z `routeProgress(route, here).step.instruction`, pozostały dystans i czas (etaMin), strzałka obrócona wg `bearingDeg` minus kompas (masz HomeCompass — użyj tego samego mechanizmu).
   - TTS czyta polecenie przy każdej zmianie kroku. `offRoute` → przelicz trasę. `arrived` → „Jest Pan na miejscu: <opis miejsca z profilu>” + zdarzenie `route_arrived`.
   - Start: zdarzenie `route_started` {placeId, distanceM, mode}.
   - Tryb DEV: działa z symulowaną lokalizacją i trasami GPX (masz src/monitoring/simulation.ts).

5. **Łącznik: SMS i telefon jednym dotknięciem.**
   - Z zasięgiem: `rankContacts(profile, now, here)` → pierwsza osoba. `draftSms({ profile, contact, now, location, nearestStreet: nearestStreetName(graph, here), intent, patientWords })`.
   - Wysyłka: istniejące src/patient/outbox.ts (`queueMessage` z `text: draft.body`, `sendOutboxItem(item, "sms")`). Otwiera gotowy SMS, użytkownik naciska „Wyślij” (iOS nie pozwala wysłać bez kliknięcia).
   - Bez zasięgu: wiadomość czeka w kolejce i wychodzi po powrocie sieci (już to masz).
   - Położenie w SMS-ie tylko, gdy kontakt ma `shareLocation: true` w profilu (draftSms pilnuje tego sam).
   - Zdarzenie `contact_drafted` {contactId, includesLocation, channel}.

6. **Synchronizacja z komputerem opiekunki** (src/sync/). API w docs/sync-api.md (serwer: `npm run agent:serve`).
   - Ekran parowania: wpisanie albo wklejenie treści QR (expo-camera opcjonalnie, jeśli zdążysz) → `parsePairingPayload` z core → zapis url+token w expo-secure-store.
   - Synchronizacja automatyczna przy starcie i co 5 min, gdy serwer odpowiada na /health (czyli tylko w domowym Wi-Fi): POST /events (w tym `location_sample` — z nich opiekunka wykrywa częste miejsca), POST /tasks (zadania pacjenta, także na jutro), GET /profile + `acceptServerProfile`.
   - Status „ostatnia synchronizacja” w ustawieniach.
   - Upewnij się, że próbki lokalizacji trafiają do dziennika jako `location_sample` (co ok. 2–5 min w ruchu).

7. typecheck z roota, commit (Conventional Commits), `git fetch && git rebase origin/main`, push, PR. Po zielonym typecheck/testach możesz zmergować (squash).

## Do demo (scenariusz „mapa skarbów”, przystanki 3–6)
Złą trasę puszczamy przez GPX w symulatorze. Strażnik pyta. Pacjent pisze „nie wiem, boję się”. Tłumacz pokazuje przyciski. Z zasięgiem na górze jest „Zadzwoń do Anny” i SMS z położeniem. Potem symulujemy brak sieci i Nawigator prowadzi ulicami do Ewy. Nagraj ten przebieg jako film (zapas na prezentację).

Raportuj: co działa na symulatorze i telefonie, czas klasyfikacji embeddingiem, czas liczenia trasy i problemy blokujące dłużej niż 30 min.
```
