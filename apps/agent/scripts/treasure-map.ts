/**
 * Mapa skarbów do prezentacji: prawdziwe ulice Mokotowa (graf OSM — te same dane co Nawigator)
 * w stylu pirackiej mapy, trasa pana Jana z dnia kryzysu i 9 przystanków historii. Skarb = dom.
 *
 *   npx tsx apps/agent/scripts/treasure-map.ts   → docs/pitch/mapa-skarbow.svg
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadStreetGraph, parseProfile, routeTo, type LatLng, type StreetGraphFile } from "@kotwica/core";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const file = JSON.parse(readFileSync(`${root}data/osm/mokotow.graph.json`, "utf8")) as StreetGraphFile;
const g = loadStreetGraph(file);
const profile = parseProfile(JSON.parse(readFileSync(`${root}data/profiles/jan-kowalski.json`, "utf8")));
const P = (id: string) => profile.places.find((p) => p.id === id)!;

const W = 1600;
const H = 1000;
// wycinek: od parku Dreszera na południu po mieszkanie Ewy na północy
const S = 52.1885;
const N = 52.2085;
const Wl = 20.9985;
const E = 21.0285;
const k = Math.cos((((S + N) / 2) * Math.PI) / 180);
const scale = Math.min((W - 160) / ((E - Wl) * k), (H - 160) / (N - S));
const offX = (W - (E - Wl) * k * scale) / 2;
const offY = (H - (N - S) * scale) / 2;
const x = (lng: number) => offX + (lng - Wl) * k * scale;
const y = (lat: number) => offY + (N - lat) * scale;

// ulice
const paths = ["", "", "", ""];
for (let i = 0; i < file.edges.length; i += 3) {
  const a = file.edges[i]!;
  const b = file.edges[i + 1]!;
  const la = file.nodes[2 * a]!, ga = file.nodes[2 * a + 1]!, lb = file.nodes[2 * b]!, gb = file.nodes[2 * b + 1]!;
  if ((la < S || la > N || ga < Wl || ga > E) && (lb < S || lb > N || gb < Wl || gb > E)) continue;
  const kind = file.kinds?.[i / 3] ?? 1;
  paths[kind] += `M${x(ga).toFixed(1)} ${y(la).toFixed(1)}L${x(gb).toFixed(1)} ${y(lb).toFixed(1)}`;
}

// trasa dnia kryzysu: dom → w stronę przychodni → skręt w złą stronę (jak t2-zla-strona.gpx) → Nawigator do Ewy → razem do domu
const home = P("home");
const wrong: LatLng[] = [{ lat: 52.199, lng: 21.01 }, { lat: 52.1968, lng: 21.0092 }, { lat: 52.1935, lng: 21.0105 }, { lat: 52.1905, lng: 21.0125 }];
const leg1 = routeTo(g, home, wrong[0]!).points;
const leg2 = wrong.slice(0, -1).flatMap((p, i) => routeTo(g, p, wrong[i + 1]!).points);
const lost = wrong[wrong.length - 1]!;
const toEwa = routeTo(g, lost, P("ewa-home"));
const back = routeTo(g, P("ewa-home"), home);
const pl = (pts: LatLng[]) => pts.map((p) => `${x(p.lng).toFixed(1)},${y(p.lat).toFixed(1)}`).join(" ");

type Stop = { n: number; at: LatLng; title: string; sub: string; dx: number; dy: number };
const stops: Stop[] = [
  { n: 1, at: home, title: "Dom, wieczór", sub: "dzień taty jedzie do córki (domowe Wi-Fi)", dx: 60, dy: -150 },
  { n: 2, at: { lat: home.lat + 0.0006, lng: home.lng + 0.0022 }, title: "Rano: plan dnia", sub: "„idę do lekarza na 9:00”", dx: 60, dy: -60 },
  { n: 3, at: wrong[1]!, title: "Skrzyżowanie", sub: "Strażnik: „Czy pamięta Pan, dokąd Pan idzie?”", dx: -420, dy: -10 },
  { n: 4, at: wrong[2]!, title: "„Nie wiem, boję się”", sub: "Tłumacz: duże przyciski", dx: -360, dy: 10 },
  { n: 5, at: lost, title: "Jeszcze jest zasięg", sub: "Łącznik: SMS do Anny jednym dotknięciem", dx: -430, dy: 30 },
  { n: 6, at: toEwa.points[Math.floor(toEwa.points.length * 0.45)]!, title: "Gaśnie światło", sub: `Nawigator: ${toEwa.distanceM} m ulicami do Ewy, offline`, dx: 40, dy: 10 },
  { n: 7, at: { lat: home.lat - 0.0010, lng: home.lng + 0.0050 }, title: "Córka w domu, laptop na baterii", sub: "Tropiciel: „Gdzie może być tata?”", dx: 50, dy: 8 },
  { n: 8, at: { lat: home.lat - 0.0030, lng: home.lng + 0.0068 }, title: "Raport dla policji", sub: "Kronikarz, lokalnie: dane wrażliwe", dx: 50, dy: 8 },
  { n: 9, at: P("ewa-home"), title: "Bezpieczny u Ewy", sub: "razem wracają do domu", dx: 40, dy: -30 },
];

const stopSvg = stops
  .map((s) => {
    const cx = x(s.at.lng);
    const cy = y(s.at.lat);
    const lx = cx + s.dx;
    const ly = cy + s.dy;
    return `<g class="stop">
  <line x1="${cx}" y1="${cy}" x2="${lx + (s.dx < 0 ? 380 : 0)}" y2="${ly}" stroke="#5B3A1A" stroke-width="1.2" stroke-dasharray="2 3"/>
  <circle cx="${cx}" cy="${cy}" r="22" fill="#F7EBD0" stroke="#5B3A1A" stroke-width="3"/>
  <text x="${cx}" y="${cy + 8}" text-anchor="middle" font-size="24" font-weight="700" fill="#8B1E1E">${s.n}</text>
  <text x="${lx}" y="${ly}" font-size="22" font-weight="700" fill="#3B240F" stroke="#F6E7C6" stroke-width="5" paint-order="stroke">${s.title}</text>
  <text x="${lx}" y="${ly + 26}" font-size="17" fill="#5B3A1A" stroke="#F6E7C6" stroke-width="4" paint-order="stroke">${s.sub}</text>
</g>`;
  })
  .join("\n");

const hx = x(home.lng);
const hy = y(home.lat);
const openTag = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Georgia, 'Times New Roman', serif" role="img" aria-label="Mapa skarbów pana Jana: prawdziwe ulice Mokotowa, trasa dnia kryzysu i 9 przystanków">`;
const base = `<defs>
  <radialGradient id="parch" cx="50%" cy="50%" r="75%">
    <stop offset="0%" stop-color="#F6E7C6"/><stop offset="70%" stop-color="#EAD3A2"/><stop offset="100%" stop-color="#C9A56A"/>
  </radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#parch)"/>
<rect x="18" y="18" width="${W - 36}" height="${H - 36}" fill="none" stroke="#6B4A24" stroke-width="4" rx="10"/>
<rect x="30" y="30" width="${W - 60}" height="${H - 60}" fill="none" stroke="#6B4A24" stroke-width="1.5" rx="6"/>
<path d="${paths[3]}" stroke="#B89768" stroke-width="0.8" fill="none" opacity="0.6"/>
<path d="${paths[2]}" stroke="#A88458" stroke-width="0.9" fill="none" stroke-dasharray="2 2" opacity="0.7"/>
<path d="${paths[1]}" stroke="#8C6A3F" stroke-width="2" fill="none" stroke-linecap="round" opacity="0.8"/>
<path d="${paths[0]}" stroke="#6B4A24" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.85"/>
<polyline points="${pl([...leg1, ...leg2])}" fill="none" stroke="#8B1E1E" stroke-width="6" stroke-dasharray="14 10" stroke-linecap="round"/>
<polyline points="${pl(toEwa.points)}" fill="none" stroke="#C26A12" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity="0.95"/>
<polyline points="${pl(back.points)}" fill="none" stroke="#2F5D2F" stroke-width="5" stroke-dasharray="4 10" stroke-linecap="round"/>
<g transform="translate(${hx},${hy})">
  <path d="M-26 -26 L26 26 M26 -26 L-26 26" stroke="#8B1E1E" stroke-width="10" stroke-linecap="round"/>
</g>
`;
const overlay = `<text x="${hx - 60}" y="${hy - 60}" text-anchor="end" font-size="26" font-weight="700" fill="#8B1E1E" stroke="#F6E7C6" stroke-width="5" paint-order="stroke">SKARB: DOM</text>
${stopSvg}
<g transform="translate(${W - 150},150)">
  <circle r="80" fill="none" stroke="#5B3A1A" stroke-width="2"/>
  <path d="M0 -90 L14 0 L0 90 L-14 0 Z" fill="#5B3A1A"/><path d="M-90 0 L0 14 L90 0 L0 -14 Z" fill="#8C6A3F"/>
  <text y="-98" text-anchor="middle" font-size="26" font-weight="700" fill="#3B240F">N</text>
</g>
<text x="70" y="95" font-size="54" font-weight="700" fill="#3B240F">Mapa skarbów pana Jana</text>
<text x="72" y="132" font-size="22" fill="#5B3A1A">Mokotów, dzień blackoutu · prawdziwe ulice z OpenStreetMap, te same, po których prowadzi Nawigator</text>
<g transform="translate(70,${H - 120})" font-size="18" fill="#3B240F">
  <line x1="0" y1="0" x2="60" y2="0" stroke="#8B1E1E" stroke-width="6" stroke-dasharray="14 10"/><text x="72" y="6">pan Jan się gubi</text>
  <line x1="0" y1="32" x2="60" y2="32" stroke="#C26A12" stroke-width="7"/><text x="72" y="38">Nawigator prowadzi offline</text>
  <line x1="0" y1="64" x2="60" y2="64" stroke="#2F5D2F" stroke-width="5" stroke-dasharray="4 10"/><text x="72" y="70">razem do domu</text>
</g>
<text x="${W - 40}" y="${H - 40}" text-anchor="end" font-size="14" fill="#5B3A1A">© OpenStreetMap contributors (ODbL) · Kotwica</text>
`;
const svg = `${openTag}\n${base}${overlay}</svg>`;
// wersja „czysta”: ulice, trasa, krzyżyk skarbu, róża wiatrów i atrybucja — bez napisów i przystanków (do animacji w prezentacji)
const clean = `${openTag}\n${base}<g transform="translate(${W - 150},150)">
  <circle r="80" fill="none" stroke="#5B3A1A" stroke-width="2"/>
  <path d="M0 -90 L14 0 L0 90 L-14 0 Z" fill="#5B3A1A"/><path d="M-90 0 L0 14 L90 0 L0 -14 Z" fill="#8C6A3F"/>
  <text y="-98" text-anchor="middle" font-size="26" font-weight="700" fill="#3B240F">N</text>
</g>\n<text x="${W - 40}" y="${H - 40}" text-anchor="end" font-size="14" fill="#5B3A1A">© OpenStreetMap contributors (ODbL) · Kotwica</text>\n</svg>`;


mkdirSync(`${root}docs/pitch`, { recursive: true });
writeFileSync(`${root}docs/pitch/mapa-skarbow.svg`, svg);
writeFileSync(`${root}docs/pitch/mapa-mokotow-czysta.svg`, clean);
// pozycje przystanków w procentach obrazka (do nakładania animowanych punktów w prezentacji)
const pct = (v: number, of: number) => Math.round((v / of) * 1000) / 10;
writeFileSync(
  `${root}docs/pitch/przystanki.json`,
  JSON.stringify(
    {
      image: { width: W, height: H, files: ["mapa-mokotow-czysta.png", "mapa-skarbow.png"] },
      treasure: { label: "Skarb: dom", xPct: pct(hx, W), yPct: pct(hy, H) },
      stops: stops.map((st) => ({ n: st.n, title: st.title, subtitle: st.sub, xPct: pct(x(st.at.lng), W), yPct: pct(y(st.at.lat), H) })),
      routes: {
        lost: { color: "#8B1E1E", desc: "pan Jan się gubi", points: [...leg1, ...leg2].filter((_, i) => i % 3 === 0).map((p) => [pct(x(p.lng), W), pct(y(p.lat), H)]) },
        navigator: { color: "#C26A12", desc: "Nawigator prowadzi offline do Ewy", points: toEwa.points.filter((_, i) => i % 3 === 0).map((p) => [pct(x(p.lng), W), pct(y(p.lat), H)]) },
        home: { color: "#2F5D2F", desc: "razem do domu", points: back.points.filter((_, i) => i % 3 === 0).map((p) => [pct(x(p.lng), W), pct(y(p.lat), H)]) },
      },
      attribution: "© OpenStreetMap contributors (ODbL)",
    },
    null,
    1,
  ),
);
console.error(`mapa: docs/pitch/mapa-skarbow.svg (${Math.round(svg.length / 1024)} KB), trasa do Ewy ${toEwa.distanceM} m`);
