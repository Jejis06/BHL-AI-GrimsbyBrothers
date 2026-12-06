import { toLocalIso } from "@kotwica/core";
import { nowIso, setSimulatedNow } from "../clock";
import { getMonitoring, setMonitoring } from "./locationStore";
import { evaluateNow, handleSample } from "./monitoringService";
import { SIM_ROUTES, type SimRoute } from "./routes.generated";
import { getEscalation } from "../decision/escalationService";

/**
 * DEV: symulowana lokalizacja do testów w symulatorze i do demo (A3 p. 6).
 * - punkt: jedna próbka w wybranym miejscu (czas rzeczywisty),
 * - trasa GPX z data/gpx/: próbki odtwarzane przyspieszone, zegar aplikacji = czas z GPX.
 */

export { SIM_ROUTES };
export type { SimRoute };

let timer: ReturnType<typeof setTimeout> | null = null;

export async function simulatePoint(lat: number, lng: number, label: string): Promise<void> {
  stopTimer();
  setSimulatedNow(null);
  setMonitoring({ sim: { route: `punkt: ${label}`, index: 1, total: 1, running: false } });
  await handleSample({ lat, lng, accuracyM: 10, ts: nowIso() }, "sim");
}

/** Odtwarza trasę: `speed`× szybciej niż w GPX (domyślnie 30×: krok 30 s → 1 s). */
export function startRoute(route: SimRoute, speed = 30): void {
  stopTimer();
  setMonitoring({ sim: { route: route.id, index: 0, total: route.points.length, running: true } });
  const step = async (i: number) => {
    const p = route.points[i];
    if (!p || getMonitoring().sim.route !== route.id) return;
    const ts = toLocalIso(new Date(p[2]));
    setSimulatedNow(ts);
    await handleSample({ lat: p[0], lng: p[1], accuracyM: 8, ts }, "sim");
    // Alarm na ekranie = „pacjent przystaje”: dalsze odtwarzanie 30× przewijałoby zegar o minuty na sekundę
    // i drabina sama eskalowałaby „brakiem odpowiedzi”, zanim ktokolwiek zdąży odpowiedzieć. Dalej zegar idzie 1×.
    const paused = getEscalation().state.level > 0;
    setMonitoring({ sim: { route: route.id, index: i + 1, total: route.points.length, running: !paused && i + 1 < route.points.length } });
    if (paused) return;
    const next = route.points[i + 1];
    if (next) timer = setTimeout(() => void step(i + 1), Math.max(200, (next[2] - p[2]) / speed));
  };
  void step(0);
}

/** Kończy symulację: wraca czas rzeczywisty i GPS. */
export function stopSimulation(): void {
  stopTimer();
  setSimulatedNow(null);
  setMonitoring({ sim: { route: null, index: 0, total: 0, running: false }, recent: [], last: null, source: "gps" });
  void evaluateNow();
}

function stopTimer(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}
