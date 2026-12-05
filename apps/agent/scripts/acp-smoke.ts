/**
 * Smoke test agenta ACP: prosty klient stdio (to samo, co robi JetBrains Air).
 *
 *   npm run acp:smoke -w @kotwica/agent                 # KOTWICA_LLM=mock (bez modelu)
 *   KOTWICA_LLM=ollama-lan npm run acp:smoke -w @kotwica/agent   # z Ollamą + Bielikiem
 *   npm run acp:smoke -w @kotwica/agent -- "Jakie zadania ma pan Jan jutro?"
 *
 * Działa na KOPII profilu w katalogu tymczasowym — nie zmienia data/profiles.
 * Prośby o zgodę: domyślnie „Zapisz”; ACP_SMOKE_REJECT=1 → „Odrzuć”.
 */
import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { PROTOCOL_VERSION, client, ndJsonStream } from "@agentclientprotocol/sdk";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const llm = process.env.KOTWICA_LLM ?? "mock";
const reject = process.env.ACP_SMOKE_REJECT === "1";
const prompts = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["Jakie zadania ma pan Jan jutro?", "Dodaj wizytę u dr Nowak jutro o 10:00 w przychodni.", "Pokaż dziennik zdarzeń z dziś."];

const dir = await mkdtemp(join(tmpdir(), "kotwica-acp-"));
const profilePath = join(dir, "profile.json");
const logPath = join(dir, "events.jsonl");
await copyFile(here("../../../data/profiles/jan-kowalski.json"), profilePath);
const before = JSON.parse(await readFile(profilePath, "utf8")) as { version: number; tasks: unknown[] };

const child = spawn(process.execPath, ["--import", "tsx", here("../src/index.ts")], {
  env: {
    ...process.env,
    KOTWICA_LLM: llm,
    KOTWICA_PROFILE: profilePath,
    KOTWICA_LOG: logPath,
    KOTWICA_NOW: process.env.KOTWICA_NOW ?? "2026-12-05T18:00:00+01:00",
  },
  stdio: ["pipe", "pipe", "inherit"], // stderr agenta = logi, widoczne w konsoli
});

const stream = ndJsonStream(
  Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
  Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
);

let permissionAsked = 0;
let agentErrors = 0;
const out = (s: string) => {
  if (/Błąd agenta/.test(s)) agentErrors++;
  return process.stdout.write(s);
};

const app = client({ name: "acp-smoke" })
  .onNotification("session/update", ({ params }) => {
    const u = params.update;
    if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") out(u.content.text);
    else if (u.sessionUpdate === "tool_call") out(`\n  [tool_call ${u.kind ?? ""}/${u.status ?? ""}] ${u.title}\n`);
    else if (u.sessionUpdate === "tool_call_update") out(`  [tool_call_update ${u.status ?? ""}]\n`);
  })
  .onRequest("session/request_permission", ({ params }) => {
    permissionAsked++;
    const choice = reject ? "reject" : "allow";
    out(`\n  [request_permission] ${params.toolCall.title} → ${choice}\n`);
    return { outcome: { outcome: "selected", optionId: choice } };
  });

let failed = false;
try {
  await app.connectWith(stream, async (agent) => {
    const init = await agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "acp-smoke", version: "0.0.1" },
    });
    out(`initialize OK: ${init.agentInfo?.title} (protokół ${init.protocolVersion})\n`);
    const { sessionId } = await agent.request("session/new", { cwd: process.cwd(), mcpServers: [] });
    out(`session/new OK: ${sessionId}\n`);
    for (const text of prompts) {
      out(`\n> ${text}\n`);
      const res = await agent.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
      out(`\n  [stopReason=${res.stopReason}]\n`);
    }
  });
} catch (e) {
  failed = true;
  console.error("BŁĄD:", e);
} finally {
  child.kill();
}

const after = JSON.parse(await readFile(profilePath, "utf8")) as { version: number; tasks: { title: string; dueAt: string }[] };
const logLines = (await readFile(logPath, "utf8").catch(() => "")).trim().split("\n").filter(Boolean);
const types = logLines.map((l) => (JSON.parse(l) as { type: string }).type);
out(
  `\n--- wynik ---\nzgody: ${permissionAsked}, profil v${before.version} → v${after.version}, zadań ${before.tasks.length} → ${after.tasks.length}\n` +
    `dziennik (${logPath}): ${types.length} zdarzeń [${[...new Set(types)].join(", ")}]\n`,
);
if (llm === "mock" && prompts.some((p) => /dodaj/i.test(p))) {
  const expectWrite = !reject;
  const wrote = after.tasks.length === before.tasks.length + 1;
  const ok = agentErrors === 0 && permissionAsked > 0 && wrote === expectWrite && types.includes(expectWrite ? "action_confirmed" : "action_rejected");
  out(ok ? "SMOKE OK\n" : "SMOKE FAIL\n");
  if (!ok) failed = true;
}
if (agentErrors > 0) {
  out(`błędy agenta: ${agentErrors}\n`);
  failed = true;
}
process.exit(failed ? 1 : 0);
