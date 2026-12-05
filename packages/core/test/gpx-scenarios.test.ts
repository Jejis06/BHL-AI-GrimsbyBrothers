// Odtwarza trasy demo z data/gpx przez wyzwalacze (SPEC §14) — sprawdza, że scenariusze prezentacji działają.
import { describe, expect, it } from "vitest";
import { addMinutesIso, evaluateTriggers, type LocationSample, type TriggerInput } from "../src";
import { profile } from "./helpers";
import ewaGpx from "../../../data/gpx/objazd-do-ewy.gpx?raw";
import nocGpx from "../../../data/gpx/noc.gpx?raw";
import t2Gpx from "../../../data/gpx/t2-zla-strona.gpx?raw";

const GPX: Record<string, string> = { "t2-zla-strona": t2Gpx, "objazd-do-ewy": ewaGpx, noc: nocGpx };

function load(name: string): LocationSample[] {
  const xml = GPX[name]!;
  return [...xml.matchAll(/<trkpt lat="([\d.]+)" lon="([\d.]+)"><time>([^<]+)<\/time>/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
    // UTC → lokalny czas z offsetem (+01:00, grudzień)
    ts: addMinutesIso(`${m[3]!.slice(0, 19)}+01:00`, 60),
  }));
}

/** Pierwszy moment trasy, w którym odpala dany wyzwalacz. */
function firstFiring(track: LocationSample[], over: Partial<TriggerInput>, trigger: string) {
  for (let i = 0; i < track.length; i++) {
    const loc = track[i]!;
    const fired = evaluateTriggers({ profile, now: loc.ts, location: loc, recentLocations: track.slice(Math.max(0, i - 40), i), ...over });
    const f = fired.find((x) => x.trigger === trigger);
    if (f) return { i, at: loc.ts, f };
  }
  return null;
}

describe("trasy demo GPX", () => {
  it("t2-zla-strona: T2 (oddalanie od przychodni) w ciągu ~15 min", () => {
    const track = load("t2-zla-strona");
    const hit = firstFiring(track, { activeTaskId: "t2" }, "T2_moving_away");
    expect(hit).not.toBeNull();
    expect(hit!.f.placeId).toBe("clinic");
    expect(hit!.i * 0.5).toBeLessThan(16);
  });

  it("objazd-do-ewy: z objazdem do Ewy T2 nie odpala", () => {
    const track = load("objazd-do-ewy");
    expect(firstFiring(track, { activeTaskId: "t2", detour: { placeId: "ewa-home" } }, "T2_moving_away")).toBeNull();
  });

  it("noc: T4 zaraz po wyjściu z domu", () => {
    const track = load("noc");
    const hit = firstFiring(track, {}, "T4_night");
    expect(hit).not.toBeNull();
    expect(hit!.i).toBeLessThan(6);
  });
});
