import { loadStreetGraph, type StreetGraph, type StreetGraphFile } from "@kotwica/core";

/**
 * Graf ulic Mokotowa (OSM, ODbL) — wczytywany raz, leniwie (pierwsze użycie Nawigatora / Łącznika).
 * Plik: data/osm/mokotow.graph.json (format StreetGraphFile z core). Metro dołącza go do bundla.
 */
let graph: StreetGraph | null = null;
let loadMs: number | null = null;

export function getStreetGraph(): StreetGraph | null {
  if (graph) return graph;
  try {
    const t0 = Date.now();
    // require (nie import) — duży JSON parsowany dopiero, gdy jest potrzebny
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const file = require("../../../../data/osm/mokotow.graph.json") as StreetGraphFile;
    graph = loadStreetGraph(file);
    loadMs = Date.now() - t0;
  } catch {
    graph = null;
  }
  return graph;
}

export function streetGraphLoadMs(): number | null {
  return loadMs;
}
