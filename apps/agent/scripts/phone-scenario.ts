/**
 * Scenariusz telefonu pacjenta bez UI (przystanki 3–6 mapy skarbów), na tych samych funkcjach core co aplikacja:
 * Strażnik (wyzwalacze na trasie GPX) → Tłumacz (polski model embeddingowy albo słowa kluczowe) → opcje →
 * Łącznik (SMS) → Nawigator (trasa po OSM i postęp). Sprawdzian całego potoku i zapas na demo.
 *
 *   llama-server -m models/mmlw-e5-small-q8_0.gguf --embedding --pooling cls --port 8090   # opcjonalnie
 *   npx tsx apps/agent/scripts/phone-scenario.ts ["nie wiem, boję się"]
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  EmbeddingIntentClassifier,
  addMinutesIso,
  buildCrisisOptions,
  classifyIntent,
  draftSms,
  evaluateTriggers,
  loadStreetGraph,
  nearestStreetName,
  nextEscalation,
  initialEscalationState,
  parseProfile,
  rankContacts,
  routeProgress,
  routeTo,
  type EmbeddingProvider,
  type LocationSample,
  type StreetGraphFile,
} from "@kotwica/core";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const profile = parseProfile(JSON.parse(readFileSync(`${root}data/profiles/jan-kowalski.json`, "utf8")));
const graph = loadStreetGraph(JSON.parse(readFileSync(`${root}data/osm/mokotow.graph.json`, "utf8")) as StreetGraphFile);
const words = process.argv[2] ?? "nie wiem, boję się";
const say = (who: string, s: string) => console.log(`${who.padEnd(10)} │ ${s}`);

// trasa demo: wyjście do przychodni (zadanie t2, 7.12 9:00), skręt na południe
const gpx = readFileSync(`${root}data/gpx/t2-zla-strona.gpx`, "utf8");
const track: LocationSample[] = [...gpx.matchAll(/<trkpt lat="([\d.]+)" lon="([\d.]+)"><time>([^<]+)<\/time>/g)].map((m) => ({
  lat: Number(m[1]),
  lng: Number(m[2]),
  ts: addMinutesIso(`${m[3]!.slice(0, 19)}+01:00`, 60),
}));

console.log("— Przystanek 3: Strażnik (trasa GPX t2-zla-strona, tryb samolotowy) —");
let fired: ReturnType<typeof evaluateTriggers>[number] | undefined;
let at: LocationSample = track[0]!;
for (let i = 0; i < track.length && !fired; i++) {
  at = track[i]!;
  fired = evaluateTriggers({ profile, now: at.ts, location: at, recentLocations: track.slice(Math.max(0, i - 40), i), activeTaskId: "t2" }).find((f) => f.trigger === "T2_moving_away");
}
if (!fired) throw new Error("T2 nie odpalił na trasie demo");
say("Strażnik", `${at.ts.slice(11, 16)} ${fired.trigger}: ${fired.reason}`);
const esc = nextEscalation(initialEscalationState(at.ts), { type: "trigger", firing: fired, now: at.ts }, profile);
for (const e of esc.effects) if (e.type === "ask") say("telefon", `🔊 „${e.text}”`);

console.log(`\n— Przystanek 4: Tłumacz — pan Jan: „${words}” —`);
const embedUrl = process.env.KOTWICA_EMBED_URL ?? "http://localhost:8090";
let clf: EmbeddingIntentClassifier | null = null;
if (await fetch(`${embedUrl}/health`).then((r) => r.ok, () => false)) {
  const provider: EmbeddingProvider = {
    id: "mmlw-e5-small",
    embed: async (texts) => {
      const r = await fetch(`${embedUrl}/v1/embeddings`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: texts }) });
      return ((await r.json()) as { data: { embedding: number[] }[] }).data.map((d) => d.embedding);
    },
  };
  clf = new EmbeddingIntentClassifier(provider);
  await clf.init();
}
const intent = await classifyIntent(words, profile, clf);
say("Tłumacz", `intencja: ${intent.intent} (${intent.method}${clf ? ", polski model 126 MB" : ", bez modelu"}, pewność ${Math.round(intent.confidence * 100)}%${intent.latencyMs !== undefined ? `, ${intent.latencyMs} ms` : ""})`);
const context = { now: at.ts, location: at, activeTaskId: "t2" };
const online = buildCrisisOptions({ profile, context, intent, network: "online" });
say("telefon", `przyciski (jest zasięg): ${online.map((o) => `[${o.label}]`).join(" ")}`);

console.log("\n— Przystanek 5: Łącznik (jest jeszcze zasięg) —");
const ranked = rankContacts(profile, at.ts, at);
say("Łącznik", `kolejność: ${ranked.map((r) => `${r.contact.name.split(" ")[0]} (${r.reasons.join("; ") || "—"})`).join(" → ")}`);
const contact = { ...ranked[0]!.contact, shareLocation: true };
const sms = draftSms({ profile, contact, now: at.ts, location: at, nearestStreet: nearestStreetName(graph, at), intent: intent.intent, patientWords: words });
say("SMS", `do ${sms.to}: ${sms.body}`);

console.log("\n— Przystanek 6: blackout, Nawigator do Ewy (offline) —");
const offline = buildCrisisOptions({ profile, context, intent: await classifyIntent("idę do Ewy", profile, clf), network: "offline" });
say("telefon", `przyciski (brak sieci): ${offline.map((o) => `[${o.label}]`).join(" ")}`);
const ewa = profile.places.find((p) => p.id === "ewa-home")!;
const t0 = performance.now();
const route = routeTo(graph, at, ewa, ewa.name);
say("Nawigator", `${route.distanceM} m, ok. ${route.etaMin} min, ${route.steps.length} poleceń, liczone w ${(performance.now() - t0).toFixed(1)} ms (${route.mode === "graph" ? "ulicami" : "linia prosta"})`);
for (const s of route.steps) say("", `• ${s.instruction}`);
for (const frac of [0, 0.5, 1]) {
  const p = route.points[Math.min(route.points.length - 1, Math.round(frac * (route.points.length - 1)))]!;
  const pr = routeProgress(route, p);
  say("postęp", `${Math.round(frac * 100)}%: zostało ${pr.remainingM} m, kierunek ${pr.direction}${pr.arrived ? ` → na miejscu: ${ewa.description}` : ""}`);
}
