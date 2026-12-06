import { describe, expect, it } from "vitest";
import { bearingDeg, bearingToDirectionPl, formatDistancePl, haversineM, isInside, nearestPlace, parseProfile } from "../src";
import raw from "../../../data/profiles/jan-kowalski.json";

const PKiN = { lat: 52.2318, lng: 21.0059 };
const ZAMEK = { lat: 52.2479, lng: 21.0152 };

describe("geo", () => {
  it("haversine: PKiN → Zamek Królewski ≈ 1,9 km", () => {
    const d = haversineM(PKiN, ZAMEK);
    expect(d).toBeGreaterThan(1850);
    expect(d).toBeLessThan(1960);
    expect(haversineM(PKiN, PKiN)).toBe(0);
  });

  it("bearing i kierunki po polsku", () => {
    expect(bearingToDirectionPl(bearingDeg({ lat: 52, lng: 21 }, { lat: 53, lng: 21 }))).toBe("północ");
    expect(bearingToDirectionPl(bearingDeg({ lat: 52, lng: 21 }, { lat: 52, lng: 22 }))).toBe("wschód");
    expect(bearingToDirectionPl(bearingDeg({ lat: 52, lng: 21 }, { lat: 51, lng: 21 }))).toBe("południe");
    expect(bearingToDirectionPl(bearingDeg({ lat: 52, lng: 21 }, { lat: 52, lng: 20 }))).toBe("zachód");
    expect(bearingToDirectionPl(45)).toBe("północny wschód");
    expect(bearingToDirectionPl(225)).toBe("południowy zachód");
    expect(bearingToDirectionPl(359)).toBe("północ");
    // Zamek leży na północ / lekko na wschód od PKiN
    expect(bearingToDirectionPl(bearingDeg(PKiN, ZAMEK))).toBe("północ");
  });

  it("isInside i nearestPlace na profilu", () => {
    const p = parseProfile(raw);
    const home = p.places.find((x) => x.id === "home")!;
    expect(isInside(home, home.lat, home.lng)).toBe(true);
    expect(isInside(home, PKiN.lat, PKiN.lng)).toBe(false);
    const n = nearestPlace(p.places, { lat: 52.2024, lng: 21.0039 });
    expect(n?.place.id).toBe("clinic");
    expect(n?.inside).toBe(true);
  });

  it("formatDistancePl", () => {
    expect(formatDistancePl(337)).toBe("około 340 metrów");
    expect(formatDistancePl(1234)).toBe("około 1,2 km");
  });
});

describe("formatDistancePl na granicy kilometra", async () => {
  const { formatDistancePl } = await import("../src");
  it("996 m → około 1,0 km; 994 m → około 990 metrów", () => {
    expect(formatDistancePl(996)).toBe("około 1,0 km");
    expect(formatDistancePl(994)).toBe("około 990 metrów");
  });
});
