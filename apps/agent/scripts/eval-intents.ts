/**
 * Test Tłumacza: czy model decyzyjny rozumie pacjenta lepiej niż słowa kluczowe? (docs/eval.md)
 *
 *   llama-server -m mmlw-e5-small-q8_0.gguf --embedding --pooling cls --port 8090   # polski model embeddingowy
 *   npx tsx apps/agent/scripts/eval-intents.ts [--out docs/eval.md]
 *
 * Zbiór: data/eval/utterances.jsonl (57 wypowiedzi, rozłącznych z przykładami klasyfikatora).
 * Warianty:
 *  1. słowa kluczowe (classifyIntentKeywords, bez modelu),
 *  2. polski model embeddingowy sdadas/mmlw-e5-small (GGUF Q8_0, 126 MB) — ten sam kod k-NN co na telefonie,
 *  3. Bielik 4.5B (Ollama) jako klasyfikator z odpowiedzią ograniczoną schematem do listy intencji.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  EmbeddingIntentClassifier,
  INTENTS,
  classifyIntentKeywords,
  classifyIntent,
  parseProfile,
  type EmbeddingProvider,
  type Intent,
} from "@kotwica/core";
import { ollamaFromEnv } from "../src/llm/OllamaProvider";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const profile = parseProfile(JSON.parse(readFileSync(`${root}data/profiles/jan-kowalski.json`, "utf8")));
const data = readFileSync(`${root}data/eval/utterances.jsonl`, "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as { text: string; intent: Intent });
const EMBED_URL = process.env.KOTWICA_EMBED_URL ?? "http://localhost:8090";

const llamaServer: EmbeddingProvider = {
  id: "mmlw-e5-small-q8_0",
  async embed(texts) {
    const res = await fetch(`${EMBED_URL}/v1/embeddings`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: texts }) });
    const j = (await res.json()) as { data: { embedding: number[] }[] };
    return j.data.map((d) => d.embedding);
  },
};

type Row = { text: string; gold: Intent; pred: Intent; ms: number };
const variants: { name: string; run: (t: string) => Promise<{ intent: Intent; ms: number }> }[] = [];

variants.push({
  name: "Słowa kluczowe (bez modelu)",
  run: async (t) => {
    const s = performance.now();
    const r = classifyIntentKeywords(t, profile);
    return { intent: r.intent, ms: performance.now() - s };
  },
});

const clf = new EmbeddingIntentClassifier(llamaServer, { minSimilarity: Number(process.env.KOTWICA_MIN_SIM ?? 0.8) });
try {
  await clf.init();
  variants.push({
    name: "Polski model embeddingowy mmlw-e5-small (126 MB, k-NN)",
    run: async (t) => {
      const s = performance.now();
      const r = await clf.classify(t, profile);
      return { intent: r.intent, ms: performance.now() - s };
    },
  });
  variants.push({
    name: "Hybryda: embedding, a przy niepewności słowa kluczowe (classifyIntent)",
    run: async (t) => {
      const s = performance.now();
      const r = await classifyIntent(t, profile, clf);
      return { intent: r.intent, ms: performance.now() - s };
    },
  });
} catch (e) {
  console.error(`(pomijam embeddingi: ${(e as Error).message})`);
}

const ollama = ollamaFromEnv();
if (await ollama.ready()) {
  const schema = { type: "object", properties: { intent: { type: "string", enum: [...INTENTS] } }, required: ["intent"] };
  const sys = `Klasyfikujesz krótką wypowiedź starszej osoby, która może być zagubiona. Zwróć JSON {"intent": ...} z jedną etykietą:
go_home — chce wrócić do domu; go_place — chce iść do konkretnego miejsca (lekarz, apteka, znajoma); contact — chce zadzwonić lub napisać do bliskich;
scared — boi się, panika, źle się czuje; lost — nie wie, gdzie jest lub po co wyszedł; ok — wszystko w porządku, wie, dokąd idzie; unknown — nie na temat.`;
  variants.push({
    name: `${ollama.model} (klasyfikacja ze schematem)`,
    run: async (t) => {
      const s = performance.now();
      const r = await ollama.chat({ messages: [{ role: "system", content: sys }, { role: "user", content: t }], jsonSchema: schema, temperature: 0 });
      let intent: Intent = "unknown";
      try {
        const v = (JSON.parse(r.text) as { intent?: string }).intent;
        if (v && (INTENTS as readonly string[]).includes(v)) intent = v as Intent;
      } catch {
        // zły JSON = unknown
      }
      return { intent, ms: performance.now() - s };
    },
  });
}

const results: { name: string; rows: Row[] }[] = [];
for (const v of variants) {
  const rows: Row[] = [];
  for (const d of data) {
    const r = await v.run(d.text);
    rows.push({ text: d.text, gold: d.intent, pred: r.intent, ms: r.ms });
  }
  results.push({ name: v.name, rows });
  const acc = rows.filter((r) => r.pred === r.gold).length;
  console.error(`${v.name}: ${acc}/${rows.length}`);
}

const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};
const lines: string[] = [];
lines.push(`\n## Tłumacz: wypowiedź pacjenta → intencja (${new Date().toISOString().slice(0, 16).replace("T", " ")})\n`);
lines.push(`Zbiór: \`data/eval/utterances.jsonl\`, ${data.length} wypowiedzi w 7 klasach (potoczne, z literówkami, 3 nie na temat). Wypowiedzi nie pokrywają się z przykładami klasyfikatora (\`INTENT_EXAMPLES\`).\n`);
lines.push("| Wariant | Trafność | Mediana czasu | Bezpieczne pomyłki* | Groźne „ok”** |");
lines.push("|---|---|---|---|---|");
for (const r of results) {
  const ok = r.rows.filter((x) => x.pred === x.gold).length;
  const safe = r.rows.filter((x) => x.pred !== x.gold && x.pred === "unknown").length;
  const danger = r.rows.filter((x) => x.pred === "ok" && x.gold !== "ok" && x.gold !== "unknown").length;
  lines.push(`| ${r.name} | **${ok}/${r.rows.length} (${pct(ok, r.rows.length)})** | ${median(r.rows.map((x) => x.ms)).toFixed(median(r.rows.map((x) => x.ms)) < 10 ? 1 : 0)} ms | ${safe} | ${danger} |`);
}
lines.push("\n\\*\\* Groźne „ok”: osoba zagubiona lub przestraszona uznana za „wszystko w porządku”.");
lines.push("\n\\* Bezpieczna pomyłka = „unknown”: aplikacja pokazuje wtedy pełny zestaw przycisków, więc nie prowadzi w złe miejsce.\n");
lines.push("Per klasa (trafione / wszystkie):\n");
lines.push(`| Klasa | ${results.map((r) => r.name.split(" (")[0]).join(" | ")} |`);
lines.push(`|---|${results.map(() => "---").join("|")}|`);
for (const c of INTENTS) {
  const n = data.filter((d) => d.intent === c).length;
  if (!n) continue;
  lines.push(`| ${c} | ${results.map((r) => `${r.rows.filter((x) => x.gold === c && x.pred === c).length}/${n}`).join(" | ")} |`);
}
const best = results[1] ?? results[0]!;
const errors = best.rows.filter((x) => x.pred !== x.gold);
if (errors.length) {
  lines.push(`\nPomyłki wariantu „${best.name}”:\n`);
  for (const e of errors) lines.push(`- „${e.text}” → ${e.pred} (powinno: ${e.gold})`);
}
const md = lines.join("\n");
console.log(md);
const outIdx = process.argv.indexOf("--out");
if (outIdx > 0) appendFileSync(`${root}${process.argv[outIdx + 1]}`, md + "\n");
