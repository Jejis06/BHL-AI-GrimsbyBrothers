import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, TextInput, View } from "react-native";
import { createEvent, escalationTexts, getTodayPlan, runAgentTurn, type Action } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, getAppState, useAppState } from "../store/appStore";
import { resolveChatProvider, toolStrategyFor } from "../llm/chatProvider";
import { isContentless, isEcho, LOCAL_PROMPT_OPTIONS } from "../llm/quality";
import { BigButton, ConfirmCard } from "../patient/components";
import { patientStyles } from "../patient/style";
import { citationsText, currentContext } from "../patient/templates";
import { declineAction, executeAction } from "../patient/actions";
import { setDetour } from "../decision/escalationService";
import { say } from "../tts";
import { markMorningAnswered } from "./monitoringService";
import { setMonitoring } from "./locationStore";

/**
 * T5 — poranny check-in (SPEC §6): najpierw plan dnia (zadania + nawyki z profilu, bez LLM),
 * potem „Co Pan dziś planuje?” → planista (runAgentTurn, mode morning_plan) → akcje z potwierdzeniem.
 */
export function MorningCheckIn() {
  const { profile } = useAppState();
  const s = patientStyles(profile.preferences.fontScale);
  const ctx = currentContext();
  const plan = getTodayPlan({ profile, context: ctx });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<{ text: string; sources: string[] } | null>(null);
  const [queue, setQueue] = useState<Action[]>([]);

  async function send() {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    setText("");
    appendEvents([createEvent("patient_answer", { text: t, mode: "morning_plan", channel: "mobile" }, { now: nowIso() })]);
    // ekran zostaje otwarty — za chwilę pokażemy plan do potwierdzenia
    await markMorningAnswered(undefined, { close: false });
    try {
      const provider = await resolveChatProvider();
      const res = await runAgentTurn(provider, getAppState().profile, currentContext(), [], t, {
        mode: "morning_plan",
        toolStrategy: toolStrategyFor(provider),
        channel: "mobile",
        ...(provider.id === "local" ? LOCAL_PROMPT_OPTIONS : {}),
      });
      appendEvents(res.events);
      const bad = isEcho(res.response.say, t) || isContentless(res.response.say);
      const sayText = bad ? `${profile.identity.preferredAddress}, dobrze. Zapiszę to, co da się zapisać.` : res.response.say;
      const toConfirm: Action[] = [];
      for (const v of res.actions) {
        if (!v.ok) continue;
        if (v.requiresConfirmation) toConfirm.push(v.action);
        else {
          await executeAction(v.action);
          if (v.action.type === "add_detour") setDetour({ ...v.action.args });
        }
      }
      setReply({ text: sayText, sources: bad ? [] : res.response.citations });
      setQueue(toConfirm);
      if (!toConfirm.length) say(sayText);
    } catch {
      const msg = `${profile.identity.preferredAddress}, dobrze. Miłego dnia.`;
      setReply({ text: msg, sources: [] });
      say(msg);
    } finally {
      setBusy(false);
    }
  }

  const current = queue[0];
  async function yes() {
    if (!current) return;
    setQueue((q) => q.slice(1));
    const res = await executeAction(current);
    if (current.type === "add_detour" && res.ok) setDetour({ ...current.args });
    say(res.message);
  }
  function no() {
    if (!current) return;
    setQueue((q) => q.slice(1));
    declineAction(current);
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Text style={s.greeting}>{escalationTexts(profile).morning}</Text>
      <View style={s.answer}>
        <Text style={[s.answerText, { fontWeight: "700" }]}>Na dziś zapisane:</Text>
        {plan.data.items.length ? (
          plan.data.items.map((i) => (
            <Text key={i.id} style={s.answerText}>
              {i.time} · {i.title}
              {i.placeName ? ` — ${i.placeName}` : ""}
            </Text>
          ))
        ) : (
          <Text style={s.answerText}>Nic nie jest zapisane.</Text>
        )}
        <Text style={s.source}>{citationsText(plan.source.length ? plan.source : ["profile.tasks", "profile.routines"], profile)}</Text>
      </View>

      {busy && (
        <View style={[s.row, { alignItems: "center" }]}>
          <ActivityIndicator />
          <Text style={s.sub}>Chwileczkę…</Text>
        </View>
      )}
      {reply && (
        <View style={s.answer}>
          <Text style={s.answerText}>{reply.text}</Text>
          {!!reply.sources.length && <Text style={s.source}>{citationsText(reply.sources, profile)}</Text>}
        </View>
      )}
      {current && <ConfirmCard s={s} action={current} onYes={yes} onNo={no} />}

      {!reply && !busy && (
        <>
          <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Np. idę do Ewy na herbatę o 15" multiline accessibilityLabel="Plan na dziś" />
          <BigButton s={s} title="Wyślij" onPress={send} disabled={!text.trim()} />
          <BigButton
            s={s}
            title="Nic nowego"
            secondary
            onPress={() => {
              void markMorningAnswered();
              say(`Dobrze, ${profile.identity.preferredAddress}. Miłego dnia.`);
            }}
          />
        </>
      )}
      {(reply || !busy) && (
        <BigButton s={s} title={reply ? "Gotowe" : "Później"} secondary onPress={() => setMonitoring({ checkInOpen: false })} />
      )}
    </ScrollView>
  );
}
