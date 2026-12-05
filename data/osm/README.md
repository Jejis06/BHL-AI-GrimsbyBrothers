# data/osm — wycinek OpenStreetMap dla Nawigatora

`mokotow.graph.json` to zwarty graf ulic i chodników Mokotowa (Warszawa). Format opisuje `StreetGraphFile` w `packages/core/src/navigator`. Nawigator liczy na nim trasę pieszą (A*) w 100% offline, a telefon i panel rysują z niego mapę SVG.

- Obszar: prostokąt 52.188–52.212 N, 20.995–21.030 E (ok. 2,7 × 2,4 km wokół miejsc z profilu syntetycznego).
- Zawartość: 23 tys. węzłów, 27 tys. odcinków, 160 nazw ulic, 826 KB.
- Pobrano 5.12.2026 z Overpass API (`overpass-api.de`) tym zapytaniem:

```
[out:json][timeout:60];
way["highway"~"^(primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|footway|path|steps|service|cycleway|track)$"]["access"!~"private|no"]["foot"!="no"](52.188,20.995,52.212,21.030);
out body;>;out skel qt;
```

- Konwersja do grafu:

```bash
node packages/core/scripts/build-street-graph.mjs overpass.json data/osm/mokotow.graph.json
```

**Licencja:** © OpenStreetMap contributors, Open Database License (ODbL) 1.0 — https://www.openstreetmap.org/copyright. Atrybucja jest też w polu `attribution` pliku i musi być widoczna na mapie w aplikacji i w panelu.
