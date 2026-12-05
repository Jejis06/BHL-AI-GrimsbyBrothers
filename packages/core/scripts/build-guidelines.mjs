// Generuje src/rag/guidelines.generated.ts z data/guidelines/*.md,
// żeby wytyczne były dostępne w core bez fs (telefon, przeglądarka, Node).
// Uruchom po każdej zmianie wytycznych: npm run guidelines -w @kotwica/core
import { readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../../../data/guidelines/", import.meta.url));
const out = fileURLToPath(new URL("../src/rag/guidelines.generated.ts", import.meta.url));
const files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
const entries = await Promise.all(files.map(async (file) => ({ file, markdown: await readFile(dir + file, "utf8") })));
const body = `// WYGENEROWANE przez scripts/build-guidelines.mjs z data/guidelines/*.md — nie edytuj ręcznie.\n` +
  `export const GUIDELINE_FILES: readonly { file: string; markdown: string }[] = ${JSON.stringify(entries, null, 2)};\n`;
await writeFile(out, body, "utf8");
console.error(`guidelines: ${files.length} plików → ${out}`);
