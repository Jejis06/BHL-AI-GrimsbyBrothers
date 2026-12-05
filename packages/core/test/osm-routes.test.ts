// Prawdziwe trasy pana Jana na wycinku OSM Mokotowa (data/osm/mokotow.graph.json).
import { describe, expect, it } from "vitest";
import graphFile from "../../../data/osm/mokotow.graph.json";
import { haversineM, loadStreetGraph, nearestStreetName, routeProgress, routeTo, type StreetGraphFile } from "../src";
import { offset, place } from "./helpers";

const t0 = Date.now();
const g = loadStreetGraph(graphFile as unknown as StreetGraphFile);
const loadMs = Date.now() - t0;

describe("Nawigator na OSM Mokotowa", () => {
  it("graf wczytuje się szybko", () => {
    expect(g.lat.length).toBeGreaterThan(10000);
    expect(loadMs).toBeLessThan(1500);
  });
  for (const [from, to] of [["home", "clinic"], ["home", "ewa-home"], ["clinic", "pharmacy"], ["market", "home"]] as const) {
    it(`${from} → ${to}: po ulicach, dłużej niż linia prosta, < 2,5× linii prostej, < 200 ms`, () => {
      const a = place(from);
      const b = place(to);
      const t = Date.now();
      const r = routeTo(g, a, b, b.name);
      const ms = Date.now() - t;
      const straight = haversineM(a, b);
      expect(r.mode).toBe("graph");
      expect(r.distanceM).toBeGreaterThan(straight * 0.95);
      expect(r.distanceM).toBeLessThan(straight * 2.5);
      expect(r.steps.length).toBeGreaterThan(0);
      expect(r.steps.some((s) => s.street)).toBe(true);
      expect(ms).toBeLessThan(200);
      (globalThis as unknown as { console: { log: (s: string) => void } }).console.log(`${from}→${to}: ${r.distanceM} m (prosta ${Math.round(straight)} m), ${r.etaMin} min, ${ms} ms\n  ${r.steps.map((s) => s.instruction).join("\n  ")}`);
    });
  }
  it("zgubiony 1 km od domu → trasa do domu i postęp", () => {
    const lost = offset("home", -900, 300);
    const r = routeTo(g, lost, place("home"), "Dom");
    expect(r.mode).toBe("graph");
    const p = routeProgress(r, lost);
    expect(p.offRoute).toBe(false);
    expect(p.remainingM).toBeGreaterThan(800);
    expect(nearestStreetName(g, place("clinic"))).toBeTruthy();
    (globalThis as unknown as { console: { log: (s: string) => void } }).console.log(`zgubiony→dom: ${r.distanceM} m, krok: ${p.step.instruction}, ulica przy przychodni: ${nearestStreetName(g, place("clinic"))}`);
  });
});
