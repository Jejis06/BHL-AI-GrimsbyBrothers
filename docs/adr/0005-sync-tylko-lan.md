# 0005 — Synchronizacja tylko w domowej sieci

**Kontekst.** Opiekun potrzebuje historii (gdzie tata bywa, alarmy, plan na jutro). Serwer w chmurze oznaczałby wysyłanie wrażliwych danych poza dom.

**Decyzja.**
- Telefon synchronizuje się z laptopem opiekuna tylko w domowym Wi-Fi: HTTP w LAN, parowanie kodem QR z tokenem.
- Profil opiekuna wygrywa, zadania pacjenta i zdarzenia są dopisywane po `id`.
- Reguły łączenia to czyste funkcje w `packages/core/src/sync`.

**Konsekwencje.**
- Dane nie opuszczają domu.
- W terenie telefon działa sam.
- W blackoucie opiekun ma stan z ostatniej synchronizacji, a Tropiciel liczy na nim.
