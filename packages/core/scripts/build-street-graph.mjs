// Buduje zwarty graf ulic (StreetGraphFile) z eksportu Overpass API (OSM JSON).
//   node packages/core/scripts/build-street-graph.mjs <overpass.json> data/osm/mokotow.graph.json
// Zapytanie użyte do pobrania: data/osm/README.md. Dane © OpenStreetMap contributors, ODbL.
import { readFileSync, writeFileSync } from "node:fs";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("użycie: build-street-graph.mjs <overpass.json> <wyjście.graph.json>");
  process.exit(1);
}
const raw = JSON.parse(readFileSync(input, "utf8"));
const coords = new Map();
for (const e of raw.elements) if (e.type === "node") coords.set(e.id, [e.lat, e.lon]);

const KINDS = ["main", "street", "foot", "service"];
const kindOf = (hw) =>
  ["primary", "secondary", "tertiary"].includes(hw) ? 0 : ["residential", "living_street", "unclassified"].includes(hw) ? 1 : ["footway", "pedestrian", "path", "steps", "cycleway", "track"].includes(hw) ? 2 : 3;

const idx = new Map();
const nodes = [];
const names = [];
const nameIdx = new Map();
const edges = [];
const kinds = [];
const seen = new Set();
const nodeOf = (osmId) => {
  let i = idx.get(osmId);
  if (i === undefined) {
    const c = coords.get(osmId);
    if (!c) return -1;
    i = nodes.length / 2;
    idx.set(osmId, i);
    nodes.push(Number(c[0].toFixed(5)), Number(c[1].toFixed(5)));
  }
  return i;
};
for (const w of raw.elements) {
  if (w.type !== "way" || !w.nodes) continue;
  const name = w.tags?.name ?? "";
  let n = -1;
  if (name) {
    n = nameIdx.get(name);
    if (n === undefined) {
      n = names.length;
      names.push(name);
      nameIdx.set(name, n);
    }
  }
  const kind = kindOf(w.tags?.highway);
  for (let k = 0; k + 1 < w.nodes.length; k++) {
    const a = nodeOf(w.nodes[k]);
    const b = nodeOf(w.nodes[k + 1]);
    if (a < 0 || b < 0 || a === b) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push(a, b, n);
    kinds.push(kind);
  }
}
let s = 90, wv = 180, nn = -90, e = -180;
for (let i = 0; i < nodes.length; i += 2) {
  s = Math.min(s, nodes[i]); nn = Math.max(nn, nodes[i]);
  wv = Math.min(wv, nodes[i + 1]); e = Math.max(e, nodes[i + 1]);
}
const out = {
  v: 1,
  bbox: [s, wv, nn, e],
  nodes,
  edges,
  names,
  kinds,
  kindNames: KINDS,
  attribution: "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)",
};
writeFileSync(output, JSON.stringify(out));
console.error(`graf: ${nodes.length / 2} węzłów, ${edges.length / 3} krawędzi, ${names.length} nazw ulic → ${output}`);
