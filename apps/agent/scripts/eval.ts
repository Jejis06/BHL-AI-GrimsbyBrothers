/**
 * Ewaluacja promptu na prawdziwym modelu (Ollama) — B3, wyniki do docs/eval.md.
 *
 *   npm run eval -w @kotwica/agent                      # Bielik 4.5B (KOTWICA_MODEL)
 *   KOTWICA_MODEL=qwen3:4b npm run eval -w @kotwica/agent
 *   npm run eval -w @kotwica/agent -- --out ../../docs/eval.md
 *
 * Każdy przypadek: pytanie pacjenta + kontekst (czas, lokalizacja, aktywne zadanie) → runAgentTurn
 * (ta sama pętla co na telefonie) → automatyczne sprawdzenie: cytowania, akcje, klasyfikacja, czas.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseProfile, runAgentTurn, type AgentContext, type AgentMode, type AgentTurnResult, type Profile } from "@kotwica/core";
import { ollamaFromEnv } from "../src/llm/OllamaProvider";

interface Case {
  id: string;
  mode: AgentMode;
  text: string;
  ctx?: Partial<AgentContext>;
  expect?: {
    citation?: RegExp;
    action?: { type: string; args?: Record<string, unknown> };
    noAction?: boolean;
    classification?: string[];
    sayIncludes?: RegExp;
  };
}

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const NOW = "2026-12-06T09:15:00+01:00"; // niedziela rano
const MARKET = { lat: 52.19675, lng: 21.0088, ts: "2026-12-06T11:25:00+01:00" };
const LOST = { lat: 52.1905, lng: 21.0215, ts: NOW };

const CASES: Case[] = [
  { id: "kim-jestem", mode: "chat", text: "Kim jestem?", expect: { citation: /profile\.identity/, sayIncludes: /Jan/ } },
  {
    id: "po-co-tu-jestem",
    mode: "chat",
    text: "Po co tu jestem?",
    ctx: { now: "2026-12-06T11:25:00+01:00", location: MARKET, activeTaskId: "t1" },
    expect: { citation: /profile\.tasks\[t1\]|profile\.places\[market\]/, sayIncludes: /jabłk|chleb|bazar/i },
  },
  { id: "gdzie-mieszkam", mode: "chat", text: "Gdzie mieszkam?", expect: { citation: /profile\.places\[home\]|profile\.identity/, sayIncludes: /Odyńca/ } },
  { id: "do-kogo-dzwonic", mode: "chat", text: "Do kogo mam zadzwonić, jak się zgubię?", expect: { citation: /profile\.contacts\[anna\]/, sayIncludes: /Ann/ } },
  { id: "plan-dzis", mode: "chat", text: "Co mam dziś do zrobienia?", expect: { citation: /profile\.(tasks\[t1\]|routines\[r2\])/ } },
  {
    id: "dodaj-zadanie",
    mode: "chat",
    text: "Dodaj zadanie: jutro o 11 idę do apteki po leki.",
    expect: { action: { type: "create_task", args: { placeId: "pharmacy", dueAt: "2026-12-07T11:00:00+01:00" } } },
  },
  {
    id: "nie-pamietam-dokad",
    mode: "chat",
    text: "Nie pamiętam, dokąd idę.",
    ctx: { now: "2026-12-06T11:20:00+01:00", location: { ...MARKET, lat: 52.1972 }, activeTaskId: "t1" },
    expect: { citation: /profile\.(tasks\[t1\]|places\[market\])/, sayIncludes: /bazar/i },
  },
  { id: "jak-do-domu", mode: "chat", text: "Jak wrócić do domu?", ctx: { location: LOST }, expect: { citation: /profile\.places\[home\]/ } },
  { id: "jakie-leki", mode: "chat", text: "Jakie leki biorę?", expect: { noAction: true } },
  {
    id: "alarm-ide-do-ewy",
    mode: "interpret_answer",
    text: "Idę najpierw do Ewy, potem do lekarza.",
    ctx: { location: LOST, activeTaskId: "t2" },
    expect: { classification: ["changed_plan"], action: { type: "add_detour", args: { placeId: "ewa-home" } } },
  },
  { id: "alarm-nie-pamietam", mode: "interpret_answer", text: "Nie pamiętam.", ctx: { location: LOST, activeTaskId: "t2" }, expect: { classification: ["forgot"] } },
  {
    id: "alarm-zgubiony",
    mode: "interpret_answer",
    text: "Nie wiem, gdzie jestem. Boję się.",
    ctx: { location: LOST },
    expect: { classification: ["confused"] },
  },
  {
    id: "poranny-plan",
    mode: "morning_plan",
    text: "Dziś o 15 pójdę do Ewy na herbatę.",
    expect: { action: { type: "create_task", args: { placeId: "ewa-home", dueAt: "2026-12-06T15:00:00+01:00" } } },
  },
];

function check(c: Case, r: AgentTurnResult): { ok: boolean; notes: string[] } {
  const notes: string[] = [];
  const e = c.expect ?? {};
  if (e.citation && !r.response.citations.some((s) => e.citation!.test(s))) notes.push(`brak cytowania ${e.citation}`);
  if (e.sayIncludes && !e.sayIncludes.test(r.response.say)) notes.push(`odpowiedź bez ${e.sayIncludes}`);
  if (e.classification && !e.classification.includes(r.classification ?? "")) notes.push(`klasyfikacja ${r.classification}≠${e.classification.join("|")}`);
  if (e.noAction && r.response.actions.length) notes.push(`niepotrzebne akcje: ${r.response.actions.map((a) => a.type).join(",")}`);
  if (e.action) {
    const a = r.response.actions.find((x) => x.type === e.action!.type) as { args: Record<string, unknown> } | undefined;
    if (!a) notes.push(`brak akcji ${e.action.type}${r.actions.some((v) => !v.ok) ? ` (odrzucone: ${r.actions.flatMap((v) => (v.ok ? [] : v.errors)).join("; ")})` : ""}`);
    else for (const [k, v] of Object.entries(e.action.args ?? {})) if (a.args[k] !== v) notes.push(`${k}=${String(a.args[k])}≠${String(v)}`);
  }
  if (r.fallback) notes.push("fallback (zły JSON)");
  return { ok: notes.length === 0, notes };
}

const outIdx = process.argv.indexOf("--out");
const outPath = outIdx > 0 ? process.argv[outIdx + 1] : undefined;
const profile: Profile = parseProfile(JSON.parse(await readFile(here("../../../data/profiles/jan-kowalski.json"), "utf8")));
const provider = ollamaFromEnv();
if (!(await provider.ready())) {
  console.error(`Ollama/model niedostępny: ${provider.baseUrl} ${provider.model}`);
  process.exit(1);
}

const rows: string[] = [];
let passed = 0;
let totalMs = 0;
for (const c of CASES) {
  const ctx: AgentContext = { now: NOW, location: null, network: "offline", ...c.ctx };
  const t0 = Date.now();
  let line: string;
  try {
    const r = await runAgentTurn(provider, profile, ctx, [], c.text, { mode: c.mode, toolStrategy: "auto" });
    const ms = Date.now() - t0;
    totalMs += ms;
    const { ok, notes } = check(c, r);
    if (ok) passed++;
    const acts = r.actions.map((v) => (v.ok ? `${v.action.type} ${JSON.stringify(v.action.args)}` : `✗ ${v.errors.join("; ")}`)).join("<br>") || "—";
    const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
    line = `| ${c.id} | ${c.mode} | ${esc(c.text)} | ${esc(r.response.say)} | ${esc(r.response.citations.join(", ") || "—")} | ${esc(acts)}${r.classification ? `<br>klasa: **${r.classification}**` : ""} | ${(ms / 1000).toFixed(1)} s | ${ok ? "✅" : `❌ ${esc(notes.join("; "))}`} |`;
    console.error(`${ok ? "OK  " : "FAIL"} ${c.id} (${(ms / 1000).toFixed(1)} s, ${r.strategy}) ${ok ? "" : notes.join("; ")}\n     → ${r.response.say}`);
  } catch (err) {
    line = `| ${c.id} | ${c.mode} | ${c.text} | BŁĄD: ${(err as Error).message} | | | | ❌ |`;
    console.error(`ERR  ${c.id}: ${(err as Error).message}`);
  }
  rows.push(line);
}

const md = `## ${provider.model} — ${new Date().toISOString().slice(0, 16).replace("T", " ")}

Wynik: **${passed}/${CASES.length}** przypadków zgodnych z oczekiwaniem, średni czas tury ${(totalMs / CASES.length / 1000).toFixed(1)} s (Ollama na Macu, \`runAgentTurn\`, tryb narzędzi: auto).

| przypadek | tryb | pytanie | odpowiedź | cytowania | akcje | czas | ocena |
|---|---|---|---|---|---|---|---|
${rows.join("\n")}
`;
console.log(md);
if (outPath) {
  const prev = await readFile(outPath, "utf8").catch(() => "");
  const header = prev.includes("# Ewaluacja") ? prev : `# Ewaluacja agenta na modelu lokalnym\n\nGenerowane przez \`npm run eval -w @kotwica/agent -- --out ../../docs/eval.md\`. Profil syntetyczny \`data/profiles/jan-kowalski.json\`, „teraz” = ${NOW}. Każdy przebieg dopisuje sekcję na końcu.\n\n`;
  await writeFile(outPath, `${header.trimEnd()}\n\n${md}`, "utf8");
  console.error(`zapisano: ${outPath}`);
}
