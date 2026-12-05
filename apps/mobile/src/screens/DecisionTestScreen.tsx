import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { addMinutesIso, classifyAnswerHeuristic, DEFAULT_NO_ANSWER_MIN, type TriggerFiring, type TriggerId } from "@kotwica/core";
import { Button } from "../components";
import { colors, ui } from "../ui";
import { updateSettings, useAppState } from "../store/appStore";
import { decisionTimeoutMs, nowIso, processEscalation, reset, useEscalation } from "../decision/escalationService";
import { useLlmStatus } from "../llm/llmService";
import { setNetworkOverride, useNetwork } from "../monitoring/network";
import { useOutbox } from "../patient/outbox";

const LEVEL: Record<number, string> = { 0: "L0 cisza", 1: "L1 pytanie", 2: "L2 przypomnienie", 3: "L3 opiekun", 4: "L4 karta ICE" };

const PRESET_ANSWERS = [
  "Pamiętam, idę do apteki",
  "Nie pamiętam",
  "Nie wiem gdzie jestem, boję się",
  "Zmieniłem plan, idę najpierw do Ewy",
];

/**
 * DEV: symulacja wejść drabiny (wyzwalacz, odpowiedź pacjenta, upływ czasu, sieć) i podgląd GuardResult.
 * Ekran alarmu widać na zakładce Start / Rozmowa.
 */
export function DecisionTestScreen() {
  const { profile, settings } = useAppState();
  const llm = useLlmStatus();
  const e = useEscalation();
  const net = useNetwork();
  const outbox = useOutbox();
  const [text, setText] = useState(PRESET_ANSWERS[0]!);
  const [timeout, setTimeoutText] = useState(settings.decisionTimeoutMs ? String(settings.decisionTimeoutMs) : "");

  const task = profile.tasks.find((t) => t.status === "planned") ?? profile.tasks[0];
  const fire = (trigger: TriggerId) => {
    const now = nowIso();
    const firing: TriggerFiring = {
      trigger,
      firedAt: now,
      reason: "symulacja (DEV)",
      suggestedLevel: 1,
      ...(task && trigger !== "T4_night" ? { taskId: task.id, ...(task.placeId ? { placeId: task.placeId } : {}) } : {}),
    };
    void processEscalation({ type: "trigger", firing, now });
  };
  /** Upływ czasu bez odpowiedzi: tick „po” limicie oczekiwania na bieżącym poziomie. */
  const tickLater = () => {
    const lvl = e.state.level as 1 | 2 | 3;
    const wait = DEFAULT_NO_ANSWER_MIN[lvl] ?? 5;
    void processEscalation({ type: "tick", now: addMinutesIso(e.state.lastPromptAt ?? e.state.since, wait + 1) });
  };

  const provider = llm.status === "ready" ? "local" : settings.provider === "ollama-lan" ? "ollama-lan" : null;
  const r = e.last?.result;

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <Text style={ui.h2}>Model decyzyjny (test)</Text>
      <View style={ui.card}>
        <Text style={ui.text}>
          Stan: <Text style={{ fontWeight: "700" }}>{LEVEL[e.state.level]}</Text>
          {e.state.trigger ? ` · ${e.state.trigger}` : ""} · sieć {e.state.network ?? "online"}
        </Text>
        <Text style={ui.muted}>
          Telefon: {net.device === null ? "?" : net.device ? "online" : "offline"}
          {net.override !== null ? ` · wymuszone: ${net.override ? "online" : "offline"}` : ""} · kolejka: {outbox.filter((i) => !i.sentAt).length}
        </Text>
        <Text style={ui.muted}>
          Decyzję proponuje: {provider ?? "nikt (tylko baza nextEscalation)"} · limit {provider ? `${decisionTimeoutMs(provider)} ms` : "—"}
        </Text>
        {e.snoozedUntil && <Text style={ui.muted}>Wyciszone do: {e.snoozedUntil}</Text>}
        {e.busy && <Text style={[ui.muted, { color: colors.warn }]}>Czekam na decyzję modelu…</Text>}
      </View>

      <Text style={ui.h2}>Wyzwalacze</Text>
      <View style={ui.row}>
        <Button title="T1 nieznane miejsce" secondary onPress={() => fire("T1_unknown_place")} />
        <Button title="T2 oddalanie" secondary onPress={() => fire("T2_moving_away")} />
        <Button title="T3 spóźnienie" secondary onPress={() => fire("T3_late")} />
        <Button title="T4 noc" secondary onPress={() => fire("T4_night")} />
      </View>

      <Text style={ui.h2}>Odpowiedź pacjenta</Text>
      <View style={ui.row}>
        {PRESET_ANSWERS.map((a) => (
          <Button key={a} title={a} secondary onPress={() => setText(a)} />
        ))}
      </View>
      <TextInput style={ui.input} value={text} onChangeText={setText} multiline />
      <Text style={ui.muted}>Heurystyka: {classifyAnswerHeuristic(text)}</Text>
      <Button
        title="Wyślij odpowiedź"
        disabled={!text.trim() || e.busy}
        onPress={() => void processEscalation({ type: "answer", answer: classifyAnswerHeuristic(text), now: nowIso() }, { answerText: text })}
      />

      <Text style={ui.h2}>Czas i sieć</Text>
      <View style={ui.row}>
        <Button title="Brak odpowiedzi (tick +X min)" secondary disabled={e.state.level === 0} onPress={tickLater} />
        <Button title="Sieć: offline" secondary onPress={() => setNetworkOverride(false)} />
        <Button title="Sieć: online" secondary onPress={() => setNetworkOverride(true)} />
        <Button title="Sieć: jak telefon" secondary disabled={net.override === null} onPress={() => setNetworkOverride(null)} />
        <Button title="Reset (L0)" secondary onPress={() => void reset()} />
      </View>

      <Text style={ui.h2}>Limit czasu decyzji (ms)</Text>
      <View style={ui.row}>
        <TextInput
          style={[ui.input, { minHeight: 0, flex: 1 }]}
          value={timeout}
          onChangeText={setTimeoutText}
          keyboardType="number-pad"
          placeholder="auto (13 mini 4000 · 15 Pro 6000 · Ollama 8000 · symulator 120000)"
        />
        <Button title="Ustaw" secondary onPress={() => updateSettings({ decisionTimeoutMs: Number(timeout) > 0 ? Number(timeout) : null })} />
      </View>

      {e.last && r && (
        <View style={[ui.card, { borderLeftWidth: 4, borderLeftColor: r.accepted ? colors.ok : colors.muted }]}>
          <Text style={ui.h2}>GuardResult</Text>
          <Text style={ui.text}>
            wejście: {e.last.input.type} · model pytany: {e.last.askedModel ? `tak (${e.last.provider})` : "nie"} · {(e.last.ms / 1000).toFixed(1)} s
          </Text>
          <Text style={ui.text}>
            accepted: <Text style={{ fontWeight: "700" }}>{String(r.accepted)}</Text>
            {r.rejectedReason ? ` · rejectedReason: ${r.rejectedReason}` : ""}
          </Text>
          <Text style={ui.text}>
            poziom: baza L{r.base.state.level} → L{r.transition.state.level}
          </Text>
          <Text style={ui.text}>
            say ({r.sayFromModel ? "model" : "szablon"}): {r.say || "—"}
          </Text>
          {!!r.citations.length && <Text style={ui.muted}>citations: {r.citations.join(", ")}</Text>}
          <Text style={ui.mono}>effects: {JSON.stringify(r.transition.effects)}</Text>
          {!!r.confirmations.length && <Text style={ui.mono}>confirmations: {JSON.stringify(r.confirmations)}</Text>}
          {!!r.autoActions.length && <Text style={ui.mono}>autoActions: {JSON.stringify(r.autoActions)}</Text>}
          {!!r.rejectedActions.length && <Text style={ui.mono}>rejectedActions: {JSON.stringify(r.rejectedActions)}</Text>}
          {!!r.notes.length && <Text style={ui.muted}>notes: {r.notes.join(" · ")}</Text>}
        </View>
      )}
    </ScrollView>
  );
}
