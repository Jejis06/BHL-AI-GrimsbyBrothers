// Generuje trasy GPX do demo (SPEC §14) z punktów kontrolnych: interpolacja co ~35 m, punkt co 30 s (~1,2 m/s, tempo spaceru).
// Współrzędne miejsc z data/profiles/jan-kowalski.json (pozycje na mapie OSM, Mokotów). Uruchom: node data/gpx/make-gpx.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const P = {
  home: [52.19795, 21.01215],
  clinic: [52.20245, 21.00385],
  ewa: [52.20612, 21.00968],
};
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const dist = ([a, b], [c, d]) => {
  const x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

function route(name, desc, startIso, waypoints, stepM = 35, everyS = 30) {
  const pts = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i], b = waypoints[i + 1];
    const n = Math.max(1, Math.round(dist(a, b) / stepM));
    for (let k = 0; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  pts.push(waypoints[waypoints.length - 1]);
  const t0 = Date.parse(startIso);
  const trkpts = pts
    .map(([lat, lon], i) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><time>${new Date(t0 + i * everyS * 1000).toISOString()}</time></trkpt>`)
    .join("\n");
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Wracamy make-gpx.mjs" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${name}</name><desc>${desc}</desc></metadata>
  <trk><name>${name}</name><trkseg>
${trkpts}
  </trkseg></trk>
</gpx>
`;
  writeFileSync(fileURLToPath(new URL(`./${name}.gpx`, import.meta.url)), gpx);
  console.error(`${name}.gpx: ${pts.length} punktów, ${Math.round(((pts.length - 1) * everyS) / 60)} min`);
}

// 1. Zła strona: wyjście z domu do przychodni (zadanie t2, 7.12 9:00), po 3 min skręt na południe — od celu (T2 po ~10 min).
route(
  "t2-zla-strona",
  "Dom → w stronę przychodni, potem skręt na południe (oddalanie się od celu). Oczekiwane: T2 → L1 → (Nie) → L2.",
  "2026-12-07T08:35:00+01:00",
  [P.home, [52.1990, 21.0100], [52.1968, 21.0092], [52.1935, 21.0105], [52.1905, 21.0125], [52.1880, 21.0140]],
);

// 2. Objazd do Ewy: zamiast do przychodni pacjent idzie na Narbutta. Po odpowiedzi „Idę najpierw do Ewy” → add_detour, T2 milknie.
route(
  "objazd-do-ewy",
  "Dom → mieszkanie Ewy (Narbutta 40). Oczekiwane: T2 względem przychodni, odpowiedź changed_plan → add_detour, monitoring przestawiony.",
  "2026-12-07T08:35:00+01:00",
  [P.home, [52.2005, 21.0125], [52.2035, 21.0110], [52.2060, 21.0100], P.ewa],
);

// 3. Noc: wyjście z domu o 23:30 na wschód, za Puławską. Oczekiwane: T4 → L1; brak odpowiedzi → L2 → L3; offline → L4 karta ICE.
route(
  "noc",
  "Wyjście z domu o 23:30 na wschód. Oczekiwane: T4 (noc), brak reakcji → eskalacja do L4 (karta ICE) przy braku sieci.",
  "2026-12-06T23:30:00+01:00",
  [P.home, [52.1985, 21.0160], [52.1992, 21.0215], [52.2000, 21.0270], [52.2010, 21.0330]],
);
