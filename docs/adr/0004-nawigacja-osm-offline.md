# 0004 — Nawigacja offline: graf OSM + A*

**Kontekst.** W blackoucie nie działają mapy online. Linia prosta „w stronę domu” prowadzi przez ogrodzenia i jezdnie.

**Decyzja.**
- Wycinek OpenStreetMap (ODbL) zapisany jako zwarty graf: `data/osm/mokotow.graph.json`, 826 KB, 23 tys. węzłów.
- Trasa liczona przez A* w czystym TypeScripcie (`packages/core/src/navigator`), w 0–3 ms.
- Polecenia po polsku: krótkie odcinki sklejone, nazwy ulic bez odmiany.
- Mapę rysujemy jako SVG z tych samych danych w telefonie i w panelu, bez kafelków i bez natywnego modułu map.
- Prowadzimy tylko do domu i miejsc zatwierdzonych przez opiekuna.

**Konsekwencje.**
- Działa offline i jest powtarzalne (testy na prawdziwych trasach).
- Obszar trzeba pobrać wcześniej: skrypt `build-street-graph.mjs`.
- Ta sama mapa występuje w aplikacji, w panelu i w prezentacji.
