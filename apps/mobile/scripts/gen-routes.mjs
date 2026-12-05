// Generuje src/monitoring/routes.generated.ts z data/gpx/*.gpx (trasy demo DEV, SPEC §14).
// Użycie: node apps/mobile/scripts/gen-routes.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const gpxDir = join(here, "../../../data/gpx");
const out = join(here, "../src/monitoring/routes.generated.ts");

const routes = readdirSync(gpxDir)
  .filter((f) => f.endsWith(".gpx"))
  .sort()
  .map((f) => {
    const xml = readFileSync(join(gpxDir, f), "utf8");
    const name = /<name>([^<]*)<\/name>/.exec(xml)?.[1] ?? f.replace(/\.gpx$/, "");
    const desc = /<desc>([^<]*)<\/desc>/.exec(xml)?.[1] ?? "";
    const points = [...xml.matchAll(/<trkpt lat="([\d.-]+)" lon="([\d.-]+)">\s*<time>([^<]+)<\/time>/g)].map((m) => [
      Number(m[1]),
      Number(m[2]),
      Date.parse(m[3]),
    ]);
    return { id: f.replace(/\.gpx$/, ""), name, desc, points };
  });

const body = `// WYGENEROWANE przez scripts/gen-routes.mjs z data/gpx/*.gpx — nie edytuj ręcznie.
export interface SimRoute {
  id: string;
  name: string;
  desc: string;
  /** [lat, lng, czas UTC w ms] */
  points: [number, number, number][];
}

export const SIM_ROUTES: SimRoute[] = ${JSON.stringify(routes)};
`;
writeFileSync(out, body);
console.log(`routes: ${routes.map((r) => `${r.id}(${r.points.length})`).join(", ")}`);
