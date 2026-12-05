import { useState } from "react";
import { ActivityIndicator, ScrollView, Switch, Text, TextInput, View } from "react-native";
import {
  AGENT_RESPONSE_JSON_SCHEMA,
  buildSystemPrompt,
  parseAgentResponse,
  type ChatResponse,
  type ParseAgentResponseResult,
} from "@kotwica/core";
import { Button, StatusBadge } from "../components";
import { getActiveProvider, useLlmStatus } from "../llm/llmService";
import { useAppState } from "../store/appStore";
import { colors, ui } from "../ui";

const PLAIN_SYSTEM = "Jesteś pomocnym asystentem. Odpowiadaj po polsku, krótko, w 1–3 zdaniach.";

/** Ekran testowy: tekst → odpowiedź modelu + czas; opcjonalnie wymuszony AgentResponse JSON. */
export function TestScreen() {
  const llm = useLlmStatus();
  const { profile } = useAppState();
  const [input, setInput] = useState("Dzień dobry! Jak się dziś czujesz?");
  const [structured, setStructured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ res: ChatResponse; provider: string; parsed: ParseAgentResponseResult | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    setResult(null);
    const provider = getActiveProvider();
    try {
      const res = await provider.chat({
        messages: [
          { role: "system", content: structured ? buildSystemPrompt(profile) : PLAIN_SYSTEM },
          { role: "user", content: input },
        ],
        ...(structured ? { jsonSchema: AGENT_RESPONSE_JSON_SCHEMA } : {}),
      });
      setResult({ res, provider: provider.id, parsed: structured ? parseAgentResponse(res.text) : null });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const tps = result && result.res.latencyMs > 0 ? (result.res.usage.completionTokens / result.res.latencyMs) * 1000 : 0;

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <StatusBadge s={llm} />
      {llm.firstResponseMs !== null && (
        <Text style={ui.muted}>Pierwsza odpowiedź po załadowaniu: {(llm.firstResponseMs / 1000).toFixed(2)} s</Text>
      )}
      <TextInput style={ui.input} value={input} onChangeText={setInput} multiline placeholder="Napisz wiadomość…" />
      <View style={ui.row}>
        <Switch value={structured} onValueChange={setStructured} />
        <Text style={ui.text}>Wymuś AgentResponse (JSON schema z core)</Text>
      </View>
      <Button title={busy ? "Czekam na odpowiedź…" : "Wyślij"} onPress={send} disabled={busy || !input.trim()} />
      {busy && <ActivityIndicator />}
      {error && <Text style={[ui.text, { color: colors.err }]}>{error}</Text>}
      {result && (
        <View style={ui.card}>
          <Text style={ui.muted}>
            provider: {result.provider} · {(result.res.latencyMs / 1000).toFixed(2)} s · prompt {result.res.usage.promptTokens} tok ·
            odpowiedź {result.res.usage.completionTokens} tok · {tps.toFixed(1)} tok/s
          </Text>
          <Text style={ui.mono}>{result.res.text}</Text>
          {result.res.toolCalls && <Text style={ui.mono}>tool_calls: {JSON.stringify(result.res.toolCalls, null, 2)}</Text>}
        </View>
      )}
      {result?.parsed && (
        <View style={[ui.card, { borderLeftWidth: 4, borderLeftColor: result.parsed.ok ? colors.ok : colors.err }]}>
          {result.parsed.ok ? (
            <>
              <Text style={ui.h2}>Sparsowany AgentResponse ✓</Text>
              <Text style={ui.text}>say: {result.parsed.response.say}</Text>
              <Text style={ui.muted}>citations: {JSON.stringify(result.parsed.response.citations)}</Text>
              <Text style={ui.mono}>actions: {JSON.stringify(result.parsed.response.actions, null, 2)}</Text>
            </>
          ) : (
            <Text style={[ui.text, { color: colors.err }]}>Nie przeszło walidacji: {result.parsed.error}</Text>
          )}
        </View>
      )}
    </ScrollView>
  );
}
