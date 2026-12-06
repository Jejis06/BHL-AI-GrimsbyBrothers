import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, TextInput, View } from "react-native";
import { addMinutesIso, classifyAnswerHeuristic, localTime, type Action, type EscalationEffect, type PatientAnswerClass, type Profile } from "@kotwica/core";
import { useAppState } from "../store/appStore";
import { BigButton, ConfirmCard } from "../patient/components";
import { openCrisis } from "../crisis/crisisStore";
import { patientStyles, pc, type PatientStyles } from "../patient/style";
import { citationsText, currentContext, whereAmIGoing } from "../patient/templates";
import { declineAction, executeAction } from "../patient/actions";
import { HomeCompass } from "../patient/HomeCompass";
import { OutboxBanner } from "../patient/OutboxBanner";
import { showIceCard } from "../patient/iceStore";
import { say } from "../tts";
import { answer, getEscalation, shiftConfirmation, useEscalation } from "./escalationService";

/** Czy pokazać ekran alarmu zamiast zwykłego ekranu pacjenta. */
export function useAlarmActive(): boolean {
  const e = useEscalation();
  return e.busy || e.state.level > 0 || e.confirmations.length > 0;
}

const ANSWERS: { label: string; cls: PatientAnswerClass; text: string }[] = [
  { label: "Pamiętam", cls: "remembers", text: "Pamiętam" },
  { label: "Nie pamiętam", cls: "forgot", text: "Nie pamiętam" },
  { label: "Zmieniłem plan", cls: "changed_plan", text: "Zmieniłem plan" },
];

/**
 * Ekran alarmu: renderuje WYŁĄCZNIE efekty z guardDecision (EscalationEffect) i dialogi potwierdzeń.
 * Pacjent odpowiada przyciskiem albo własnymi słowami — odpowiedź wraca do drabiny.
 */
export function AlarmPanel() {
  const { profile } = useAppState();
  const e = useEscalation();
  const s = patientStyles(profile.preferences.fontScale);
  const [text, setText] = useState("");
  const [call, setCall] = useState<Action | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const confirm = e.confirmations[0];
  const canAnswer = !e.busy && e.state.level >= 1 && e.state.level <= 3;

  async function send(t: string, cls?: PatientAnswerClass) {
    setNote(null);
    setText("");
    const c = cls ?? classifyAnswerHeuristic(t);
    // Własne słowa, które nie są „pamiętam” / „zmieniłem plan” (np. „nie wiem, boję się”), idą do Tłumacza:
    // rozpozna intencję i pokaże 2–4 duże przyciski zamiast samej drabiny (docs/DEMO.md, przystanek 3).
    if (!cls && c !== "remembers" && c !== "changed_plan") {
      openCrisis("alarm", t);
      return;
    }
    await answer(t, c);
  }

  async function yes(action: Action, fromQueue: boolean) {
    if (fromQueue) shiftConfirmation();
    else setCall(null);
    const res = await executeAction(action);
    setNote(res.message);
    say(res.message);
  }
  function no(action: Action, fromQueue: boolean) {
    if (fromQueue) shiftConfirmation();
    else setCall(null);
    declineAction(action);
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {e.busy ? (
        <View style={[s.row, { alignItems: "center" }]}>
          <ActivityIndicator size="large" />
          <Text style={s.answerText}>Chwileczkę…</Text>
        </View>
      ) : (
        e.effects.map((eff, i) => <Effect key={`${eff.type}-${i}`} eff={eff} s={s} profile={profile} onCall={(a) => setCall(a)} />)
      )}
      <OutboxBanner s={s} />
      <BigButton s={s} title="Pomóż mi" icon="heart" tone="sand" onPress={() => openCrisis("alarm")} />

      {confirm && !e.busy && <ConfirmCard s={s} action={confirm} onYes={() => yes(confirm, true)} onNo={() => no(confirm, true)} />}
      {call && !confirm && <ConfirmCard s={s} action={call} onYes={() => yes(call, false)} onNo={() => no(call, false)} />}
      {note && (
        <View style={s.answer}>
          <Text style={s.answerText}>{note}</Text>
        </View>
      )}

      {canAnswer && (
        <View style={{ gap: 10 }}>
          {ANSWERS.map((a) => (
            <BigButton key={a.cls} s={s} title={a.label} secondary onPress={() => send(a.text, a.cls)} />
          ))}
          <View style={[s.row, { alignItems: "flex-end" }]}>
            <TextInput
              style={[s.input, { flex: 1 }]}
              value={text}
              onChangeText={setText}
              placeholder="Albo proszę napisać…"
              accessibilityLabel="Odpowiedź"
            />
            <View style={{ width: 110 }}>
              <BigButton s={s} title="Wyślij" onPress={() => send(text.trim())} disabled={!text.trim()} />
            </View>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

function Effect(props: { eff: EscalationEffect; s: PatientStyles; profile: Profile; onCall: (a: Action) => void }) {
  const { eff, s, profile } = props;
  const ctx = currentContext();
  switch (eff.type) {
    case "ask":
      return <Text style={[s.hero, { fontSize: s.hero.fontSize - 6, lineHeight: s.hero.lineHeight - 6 }]}>{eff.text}</Text>;
    case "remind": {
      const a = whereAmIGoing(profile, { ...ctx, activeTaskId: eff.taskId ?? getEscalation().state.taskId ?? null });
      return <Card s={s} text={a.text} source={citationsText(a.source, profile)} />;
    }
    case "suggest_route_home":
      return (
        <View style={{ gap: 8 }}>
          <Text style={[s.answerText, { fontWeight: "700" }]}>Droga do domu:</Text>
          <HomeCompass s={s} profile={profile} />
        </View>
      );
    case "contact_caregiver": {
      const c = profile.contacts.find((x) => x.id === eff.contactId) ?? profile.contacts[0];
      if (!c) return null;
      return <BigButton s={s} icon="phone" title={`Zadzwoń: ${c.name} (${c.relation})`} onPress={() => props.onCall({ type: "call_contact", args: { contactId: c.id } })} />;
    }
    case "queue_message":
      // treść i stan kolejki pokazuje OutboxBanner (wpis dodaje escalationService)
      return null;
    case "show_ice_card":
      return <BigButton s={s} icon="shield" tone="sand" title="Pokaż kartę dla osoby, która pomoże" onPress={() => showIceCard("patient")} />;
    case "speak":
      return eff.loud ? (
        <View style={[s.answer, { borderLeftColor: pc.no }]}>
          <Text style={[s.answerText, { fontWeight: "800" }]}>{eff.text}</Text>
        </View>
      ) : (
        <Card s={s} text={eff.text} />
      );
    case "snooze":
      return <Card s={s} text={`Dobrze. Nie będę przeszkadzać przez ${eff.minutes} minut (do ${localTime(addMinutesIso(ctx.now, eff.minutes))}).`} />;
  }
}

function Card(props: { s: PatientStyles; text: string; source?: string }) {
  return (
    <View style={props.s.answer}>
      <Text style={props.s.answerText}>{props.text}</Text>
      {!!props.source && <Text style={props.s.source}>{props.source}</Text>}
    </View>
  );
}
