/**
 * Syntetyczna historia lokalizacji pana Jana (14 dni) — zbiór danych dla wykrywania miejsc, Tropiciela i panelu.
 *
 *   npx tsx apps/agent/scripts/gen-history.ts            → data/history/jan-kowalski.events.jsonl
 *
 * Deterministyczna (stałe ziarno). Spacery liczone prawdziwą trasą A* po grafie OSM Mokotowa:
 * - codziennie noc i poranek w domu,
 * - pon–sob 10:00 spacer w parku Dreszera (45 min), niedziela 10:00 msza,
 * - środa 16:00 herbata u Ewy (90 min),
 * - wt/pt ok. 11:30 bazarek, co tydzień apteka,
 * - czw/pt ok. 15:00 ławka przy kawiarni na Puławskiej — miejsca NIE MA w profilu (do wykrycia),
 * - dwa nocne wyjścia z domu (alarm T4 + eskalacja) do wykresu alarmów w panelu.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  addDays,
  createEvent,
  isoDayOfWeek,
  loadStreetGraph,
  parseProfile,
  routeTo,
  type Event,
  type LatLng,
  type StreetGraphFile,
} from "@kotwica/core";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const profile = parseProfile(JSON.parse(readFileSync(`${root}data/profiles/jan-kowalski.json`, "utf8")));
const graph = loadStreetGraph(JSON.parse(readFileSync(`${root}data/osm/mokotow.graph.json`, "utf8")) as StreetGraphFile);
const P = (id: string) => profile.places.find((p) => p.id === id)!;
/** Ławka przy kawiarni na Puławskiej — celowo poza profilem. */
const CAFE: LatLng = { lat: 52.19478, lng: 21.02215 };

// prosty deterministyczny generator liczb losowych (mulberry32)
let seed = 20261205;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const jitter = (p: LatLng, m: number): LatLng => ({ lat: p.lat + ((rnd() - 0.5) * m) / 111_320, lng: p.lng + ((rnd() - 0.5) * m) / 68_000 });
const iso = (date: string, min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.floor(min % 60);
  const s = Math.floor((min * 60) % 60);
  return `${date}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}+01:00`;
};

const events: Event[] = [];
const sample = (date: string, min: number, p: LatLng) =>
  events.push(createEvent("location_sample", { lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)), accuracyM: 8 + Math.round(rnd() * 12), source: "synthetic" }, { now: iso(date, min) }));

/** Postój: próbka co 10 min. */
function stay(date: string, from: number, to: number, p: LatLng) {
  for (let t = from; t <= to; t += 10) sample(date, t, jitter(p, 25));
}
/** Przejście trasą po ulicach: próbka co 2 min (tempo seniora). Zwraca minutę dotarcia. */
function walk(date: string, start: number, a: LatLng, b: LatLng): number {
  const r = routeTo(graph, a, b);
  const total = r.points.length;
  const minutes = Math.max(2, r.etaMin);
  for (let k = 0; k <= minutes; k += 2) {
    const idx = Math.min(total - 1, Math.round((k / minutes) * (total - 1)));
    sample(date, start + k, jitter(r.points[idx]!, 10));
  }
  return start + minutes;
}
/** Wyjście z domu do miejsca, pobyt, powrót. */
function outing(date: string, leave: number, place: LatLng, dur: number): number {
  const home = P("home");
  const arrive = walk(date, leave, home, place);
  stay(date, arrive, arrive + dur, place);
  return walk(date, arrive + dur + 1, place, home);
}

const START = "2026-11-22";
const DAYS = 14;
for (let d = 0; d < DAYS; d++) {
  const date = addDays(START, d);
  const dow = isoDayOfWeek(date);
  let t = 6 * 60 + Math.round(rnd() * 40);
  stay(date, 0, t, P("home"));
  const plan: [number, LatLng, number][] = [];
  if (dow === 7) plan.push([9 * 60 + 40, P("church"), 70]);
  else plan.push([9 * 60 + 50 + Math.round(rnd() * 15), P("park"), 40 + Math.round(rnd() * 15)]);
  if (dow === 2 || dow === 5) plan.push([11 * 60 + 20 + Math.round(rnd() * 20), P("market"), 25 + Math.round(rnd() * 10)]);
  if (dow === 1) plan.push([12 * 60 + 15, P("pharmacy"), 15]);
  if (dow === 3) plan.push([15 * 60 + 45, P("ewa-home"), 90 + Math.round(rnd() * 20)]);
  if (dow === 4 || dow === 5) plan.push([14 * 60 + 50 + Math.round(rnd() * 20), CAFE, 35 + Math.round(rnd() * 15)]);
  if (d === 9) plan.push([10 * 60 + 30, P("clinic"), 40]);
  plan.sort((a, b) => a[0] - b[0]);
  for (const [leave, place, dur] of plan) {
    const from = Math.max(t, leave);
    stay(date, t, from, P("home"));
    t = outing(date, from, place, dur);
  }
  stay(date, t, 22 * 60, P("home"));
  // dwie noce z wyjściem z domu (alarm nocny T4)
  if (d === 4 || d === 11) {
    const leave = 23 * 60 + 10;
    events.push(createEvent("trigger_fired", { trigger: "T4_night", reason: "poza domem w nocy (23:15)", source: "synthetic" }, { now: iso(date, leave + 5) }));
    events.push(createEvent("escalation_level", { from: 0, to: 1, reason: "T4_night: poza domem w nocy", source: "synthetic" }, { now: iso(date, leave + 5) }));
    const back = walk(date, leave, P("home"), jitter(P("home"), 400));
    events.push(createEvent("patient_answer", { text: "wyszedłem tylko na chwilę", classification: "remembers", source: "synthetic" }, { now: iso(date, back) }));
    events.push(createEvent("escalation_level", { from: 1, to: 0, reason: "odpowiedź: remembers", source: "synthetic" }, { now: iso(date, back) }));
  }
}

events.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
mkdirSync(`${root}data/history`, { recursive: true });
const out = `${root}data/history/jan-kowalski.events.jsonl`;
writeFileSync(out, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
console.error(`historia: ${events.length} zdarzeń, ${DAYS} dni (${START}…${addDays(START, DAYS - 1)}) → ${out}`);
