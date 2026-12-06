import { describe, expect, it } from "vitest";
import { OllamaProvider, ToolsUnsupportedError, type FetchLike } from "../src";

type Call = { url: string; body: any; headers: Record<string, string> | undefined };
function fakeFetch(handler: (c: Call) => { status?: number; json?: unknown; text?: string }) {
  const calls: Call[] = [];
  const f: FetchLike = async (url, init) => {
    const c = { url, body: init?.body ? JSON.parse(init.body) : undefined, headers: init?.headers };
    calls.push(c);
    const r = handler(c);
    const status = r.status ?? 200;
    return { ok: status < 300, status, json: async () => r.json, text: async () => r.text ?? JSON.stringify(r.json ?? "") };
  };
  return { f, calls };
}

describe("OllamaProvider (core, fetch)", () => {
  it("mapuje odpowiedź, tool calls i format JSON", async () => {
    const { f, calls } = fakeFetch(() => ({
      json: { model: "bielik", message: { content: "", tool_calls: [{ function: { name: "get_identity", arguments: "{}" } }] }, prompt_eval_count: 10, eval_count: 2 },
    }));
    const p = new OllamaProvider({ baseUrl: "http://192.168.1.5:11434/", fetch: f });
    const r = await p.chat({ messages: [{ role: "user", content: "hej" }], tools: [{ name: "get_identity", description: "x", parameters: { type: "object" } }], jsonSchema: { type: "object" } });
    expect(calls[0]?.url).toBe("http://192.168.1.5:11434/api/chat");
    expect(calls[0]?.body.format).toEqual({ type: "object" });
    expect(r.toolCalls?.[0]?.name).toBe("get_identity");
    expect(r.usage.totalTokens).toBe(12);
  });
  it("400 does not support tools → ToolsUnsupportedError i zapamiętanie", async () => {
    const { f, calls } = fakeFetch(() => ({ status: 400, text: '{"error":"model does not support tools"}' }));
    const p = new OllamaProvider({ fetch: f });
    const req = { messages: [{ role: "user" as const, content: "x" }], tools: [{ name: "a", description: "b", parameters: {} }] };
    await expect(p.chat(req)).rejects.toBeInstanceOf(ToolsUnsupportedError);
    await expect(p.chat(req)).rejects.toBeInstanceOf(ToolsUnsupportedError);
    expect(calls).toHaveLength(1);
  });
  it("ready() sprawdza, czy model jest pobrany", async () => {
    const { f } = fakeFetch(() => ({ json: { models: [{ name: "SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0" }] } }));
    expect(await new OllamaProvider({ fetch: f }).ready()).toBe(true);
    expect(await new OllamaProvider({ fetch: f, model: "qwen3:4b" }).ready()).toBe(false);
  });
});
