/**
 * Nawigator (agent na telefonie): trasa PIESZA po ulicach, w 100% offline.
 *
 * Dane: wycinek OpenStreetMap (ODbL) zapisany jako zwarty graf ulic `data/osm/*.graph.json`
 * (generuje `packages/core/scripts/build-street-graph.mjs`). Trasa: A* z heurystyką haversine.
 * Wynik: punkty trasy (do narysowania na mapie SVG), dystans, czas marszu i polecenia po polsku
 * („Skręć w lewo w ul. Racławicką, 120 m”). Bez grafu — linia prosta + kierunek (fallback).
 */
import { bearingDeg, bearingToDirectionPl, haversineM, navigation, type LatLng } from "../geo";

/** Format pliku grafu (zwarty, płaskie tablice). */
export interface StreetGraphFile {
  v: 1;
  /** [south, west, north, east] */
  bbox: [number, number, number, number];
  /** Płasko: lat0, lng0, lat1, lng1, … (5 miejsc po przecinku). */
  nodes: number[];
  /** Płasko: a0, b0, nameIdx0, a1, b1, nameIdx1, … (nameIdx -1 = bez nazwy). Krawędzie dwukierunkowe. */
  edges: number[];
  names: string[];
  /** Opcjonalnie: rodzaj drogi każdej krawędzi (indeks w kindNames), do rysowania mapy. */
  kinds?: number[];
  kindNames?: string[];
  attribution: string;
}

export interface StreetGraph {
  bbox: [number, number, number, number];
  lat: Float64Array;
  lng: Float64Array;
  /** Sąsiedztwo: dla węzła i — lista [sąsiad, długość m, nameIdx]. */
  adj: [number, number, number][][];
  names: string[];
  attribution: string;
  /** Siatka przestrzenna do szukania najbliższego węzła. */
  grid: Map<string, number[]>;
  cell: number;
}

/** Wczytuje graf z pliku JSON (raz przy starcie aplikacji). */
export function loadStreetGraph(file: StreetGraphFile, cellDeg = 0.002): StreetGraph {
  const n = file.nodes.length / 2;
  const lat = new Float64Array(n);
  const lng = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    lat[i] = file.nodes[2 * i]!;
    lng[i] = file.nodes[2 * i + 1]!;
  }
  const adj: [number, number, number][][] = Array.from({ length: n }, () => []);
  for (let e = 0; e < file.edges.length; e += 3) {
    const a = file.edges[e]!;
    const b = file.edges[e + 1]!;
    const name = file.edges[e + 2]!;
    const len = haversineM({ lat: lat[a]!, lng: lng[a]! }, { lat: lat[b]!, lng: lng[b]! });
    adj[a]!.push([b, len, name]);
    adj[b]!.push([a, len, name]);
  }
  const grid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    if (adj[i]!.length === 0) continue;
    const key = `${Math.floor(lat[i]! / cellDeg)}:${Math.floor(lng[i]! / cellDeg)}`;
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  }
  return { bbox: file.bbox, lat, lng, adj, names: file.names, attribution: file.attribution, grid, cell: cellDeg };
}

const pt = (g: StreetGraph, i: number): LatLng => ({ lat: g.lat[i]!, lng: g.lng[i]! });

/** Najbliższy węzeł grafu (w promieniu maxM). */
export function nearestNode(g: StreetGraph, p: LatLng, maxM = 400): { node: number; distanceM: number } | null {
  const ci = Math.floor(p.lat / g.cell);
  const cj = Math.floor(p.lng / g.cell);
  let best: { node: number; distanceM: number } | null = null;
  for (let r = 0; r <= 3 && !best; r++) {
    for (let di = -r; di <= r; di++) {
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        for (const i of g.grid.get(`${ci + di}:${cj + dj}`) ?? []) {
          const d = haversineM(p, pt(g, i));
          if (!best || d < best.distanceM) best = { node: i, distanceM: d };
        }
      }
    }
  }
  return best && best.distanceM <= maxM ? best : null;
}

/** Nazwa najbliższej NAZWANEJ ulicy w promieniu maxM (do SMS-a i komunikatów); chodniki bez nazwy pomijamy. */
export function nearestStreetName(g: StreetGraph, p: LatLng, maxM = 150): string | undefined {
  const ci = Math.floor(p.lat / g.cell);
  const cj = Math.floor(p.lng / g.cell);
  let best: { name: string; d: number } | undefined;
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      for (const i of g.grid.get(`${ci + di}:${cj + dj}`) ?? []) {
        const named = g.adj[i]!.find(([, , n]) => n >= 0);
        if (!named) continue;
        const d = haversineM(p, pt(g, i));
        if (d <= maxM && (!best || d < best.d)) best = { name: g.names[named[2]]!, d };
      }
    }
  }
  return best?.name;
}

export interface RouteStep {
  /** Polecenie po polsku, np. „Skręć w prawo w ul. Odyńca”. */
  instruction: string;
  street?: string;
  distanceM: number;
  /** Indeks pierwszego punktu kroku w `points`. */
  fromIndex: number;
}

export interface Route {
  points: LatLng[];
  distanceM: number;
  /** Czas marszu (min) przy tempie seniora. */
  etaMin: number;
  steps: RouteStep[];
  /** "graph" — po ulicach; "straight" — linia prosta (brak grafu lub punkt poza wycinkiem). */
  mode: "graph" | "straight";
}

/** Tempo marszu osoby starszej (m/min) ≈ 3 km/h. */
export const SENIOR_WALK_M_PER_MIN = 50;

/** Kopiec binarny dla A*. */
class MinHeap {
  private h: [number, number][] = [];
  get size() {
    return this.h.length;
  }
  push(node: number, f: number) {
    const h = this.h;
    h.push([f, node]);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p]![0] <= h[i]![0]) break;
      [h[p], h[i]] = [h[i]!, h[p]!];
      i = p;
    }
  }
  pop(): number {
    const h = this.h;
    const top = h[0]!;
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && h[l]![0] < h[m]![0]) m = l;
        if (r < h.length && h[r]![0] < h[m]![0]) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i]!, h[m]!];
        i = m;
      }
    }
    return top[1];
  }
}

/** A* po grafie ulic. Zwraca listę węzłów albo null. */
export function shortestPath(g: StreetGraph, start: number, goal: number): number[] | null {
  const n = g.lat.length;
  const gScore = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const goalPt = pt(g, goal);
  const heap = new MinHeap();
  gScore[start] = 0;
  heap.push(start, haversineM(pt(g, start), goalPt));
  while (heap.size) {
    const u = heap.pop();
    if (u === goal) break;
    if (closed[u]) continue;
    closed[u] = 1;
    for (const [v, len] of g.adj[u]!) {
      const cand = gScore[u]! + len;
      if (cand < gScore[v]!) {
        gScore[v] = cand;
        prev[v] = u;
        heap.push(v, cand + haversineM(pt(g, v), goalPt));
      }
    }
  }
  if (start !== goal && prev[goal] === -1) return null;
  const path = [goal];
  while (path[path.length - 1] !== start) path.push(prev[path[path.length - 1]!]!);
  return path.reverse();
}

function turnWord(delta: number): string {
  const d = ((delta + 540) % 360) - 180;
  if (Math.abs(d) < 30) return "Idź prosto";
  if (d >= 30 && d < 135) return "Skręć w prawo";
  if (d <= -30 && d > -135) return "Skręć w lewo";
  return "Zawróć";
}

function edgeName(g: StreetGraph, a: number, b: number): number {
  return g.adj[a]!.find(([v]) => v === b)?.[2] ?? -1;
}

/**
 * Trasa piesza z `from` do `to`. Z grafem — po ulicach; poza wycinkiem albo bez grafu — linia prosta.
 */
export function routeTo(g: StreetGraph | null, from: LatLng, to: LatLng, label = "cel"): Route {
  const straight = (): Route => {
    const nav = navigation(from, to);
    return {
      points: [from, to],
      distanceM: nav.distanceM,
      etaMin: Math.ceil(nav.distanceM / SENIOR_WALK_M_PER_MIN),
      steps: [{ instruction: `Idź na ${nav.direction} w stronę: ${label}`, distanceM: nav.distanceM, fromIndex: 0 }],
      mode: "straight",
    };
  };
  if (!g) return straight();
  const s = nearestNode(g, from);
  const t = nearestNode(g, to);
  if (!s || !t) return straight();
  const path = shortestPath(g, s.node, t.node);
  if (!path) return straight();

  const points = [from, ...path.map((i) => pt(g, i)), to];
  // kroki: sklejamy krawędzie o tej samej nazwie ulicy
  const steps: RawStep[] = [];
  let curName = path.length > 1 ? edgeName(g, path[0]!, path[1]!) : -1;
  let curDist = s.distanceM;
  let curFrom = 0;
  let prevBearing = path.length > 1 ? bearingDeg(pt(g, path[0]!), pt(g, path[1]!)) : 0;
  let firstWord = "Idź";
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k]!;
    const b = path[k + 1]!;
    const name = edgeName(g, a, b);
    const brg = bearingDeg(pt(g, a), pt(g, b));
    const len = haversineM(pt(g, a), pt(g, b));
    // nowy krok: inna ulica albo wyraźny skręt na ścieżce bez nazwy (inaczej „Idź chodnikiem, 1400 m” przykryje skręty)
    const unnamedTurn = name < 0 && curName < 0 && curDist >= 40 && Math.abs(((brg - prevBearing + 540) % 360) - 180) >= 45;
    if ((name !== curName || unnamedTurn) && k > 0) {
      steps.push(makeStep(g, firstWord, curName, curDist, curFrom));
      firstWord = turnWord(brg - prevBearing);
      curName = name;
      curDist = 0;
      curFrom = k + 1;
    }
    curDist += len;
    prevBearing = brg;
  }
  steps.push(makeStep(g, firstWord, curName, curDist + t.distanceM, curFrom));
  const merged = simplifySteps(steps);
  const last = merged[merged.length - 1];
  if (last) last.instruction += ` — do celu: ${label}`;
  const distanceM = Math.round(merged.reduce((n, x) => n + x.distanceM, 0));
  return { points, distanceM, etaMin: Math.ceil(distanceM / SENIOR_WALK_M_PER_MIN), steps: merged, mode: "graph" };
}

/** Krok w budowie: słowo skrętu trzymamy osobno, polecenie składamy na końcu. */
type RawStep = RouteStep & { word: string };

function makeStep(g: StreetGraph, word: string, nameIdx: number, dist: number, fromIndex: number): RawStep {
  const street = nameIdx >= 0 ? g.names[nameIdx] : undefined;
  return { word, instruction: "", distanceM: dist, fromIndex, ...(street ? { street } : {}) };
}

/** „Aleja Niepodległości” zostaje, „Wiktorska” → „ul. Wiktorska”. */
function streetLabel(name: string): string {
  return /^(aleja|al\.|plac|pl\.|rondo|skwer|park|bulwar)/i.test(name) ? name : `ul. ${name}`;
}

/**
 * Upraszcza kroki dla osoby starszej: odcinki < 40 m (przejścia przez jezdnię, łączniki) doklejamy
 * do następnego kroku, sąsiednie kroki tą samą ulicą łączymy. Nazwy po myślniku — bez odmiany.
 */
export function simplifySteps(steps: readonly RawStep[]): RouteStep[] {
  const xs = steps.map((s) => ({ ...s }));
  for (let i = 0; i < xs.length - 1; i++) {
    if (xs[i]!.distanceM < 40) {
      const next = xs[i + 1]!;
      next.distanceM += xs[i]!.distanceM;
      next.fromIndex = xs[i]!.fromIndex;
      if (i === 0) next.word = xs[i]!.word;
      xs.splice(i, 1);
      i--;
    }
  }
  const out: RawStep[] = [];
  for (const s of xs) {
    const prev = out[out.length - 1];
    // łączymy tylko kroki tą samą nazwaną ulicą; bezimienne ścieżki rozdzielił skręt
    if (prev && prev.street && prev.street === s.street) prev.distanceM += s.distanceM;
    else out.push(s);
  }
  return out.map((s, i) => {
    const word = i === 0 ? (s.word.startsWith("Idź") ? "Idź" : s.word) : s.word;
    const where = s.street ? ` — ${streetLabel(s.street)}` : " chodnikiem";
    return { instruction: `${word}${where}, ${Math.round(s.distanceM)} m`, distanceM: Math.round(s.distanceM), fromIndex: s.fromIndex, ...(s.street ? { street: s.street } : {}) };
  });
}

export interface NavigationProgress {
  /** Bieżące polecenie. */
  step: RouteStep;
  stepIndex: number;
  /** Ile zostało do celu (m). */
  remainingM: number;
  /** Kierunek (azymut) do punktu trasy ok. 25 m przed pacjentem — dla strzałki. */
  bearingDeg: number;
  direction: string;
  /** Czy pacjent zszedł z trasy (> offRouteM od najbliższego punktu). */
  offRoute: boolean;
  arrived: boolean;
}

/** Postęp na trasie dla bieżącej pozycji (strzałka, polecenie, zejście z trasy, dotarcie). */
export function routeProgress(route: Route, at: LatLng, opts: { offRouteM?: number; arriveM?: number; lookAheadM?: number } = {}): NavigationProgress {
  const offRouteM = opts.offRouteM ?? 60;
  const lookAheadM = opts.lookAheadM ?? 25;
  const arriveM = opts.arriveM ?? 30;
  let bestI = 0;
  let bestD = Infinity;
  route.points.forEach((p, i) => {
    const d = haversineM(at, p);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  });
  const nextI = Math.min(route.points.length - 1, bestI + 1);
  let remaining = haversineM(at, route.points[nextI]!);
  for (let i = nextI; i + 1 < route.points.length; i++) remaining += haversineM(route.points[i]!, route.points[i + 1]!);
  const end = route.points[route.points.length - 1]!;
  const arrived = haversineM(at, end) <= arriveM;
  let stepIndex = 0;
  route.steps.forEach((s, i) => {
    if (s.fromIndex <= bestI) stepIndex = i;
  });
  // strzałka: pierwszy punkt trasy co najmniej lookAheadM przed nami (najbliższy węzeł bywa kilka metrów obok → losowy kierunek)
  let aim = end;
  for (let i = nextI; i < route.points.length; i++) {
    if (haversineM(at, route.points[i]!) >= lookAheadM) {
      aim = route.points[i]!;
      break;
    }
  }
  const b = bearingDeg(at, aim);
  return {
    step: route.steps[stepIndex]!,
    stepIndex,
    remainingM: Math.round(remaining),
    bearingDeg: Math.round(b),
    direction: bearingToDirectionPl(b),
    offRoute: bestD > offRouteM,
    arrived,
  };
}
