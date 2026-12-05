import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, TextInput, View } from "react-native";
import { addMinutesIso, classifyAnswerHeuristic, localTime, type Action, type EscalationEffect, type PatientAnswerClass, type Profile } from "@kotwica/core";
import { useAppState } from "../store/appStore";
import { BigButton, ConfirmCard } from "../patient/components";
import { patientStyles, pc, type PatientStyles } from "../patient/style";
import { citationsText, currentContext, routeHome, whereAmIGoing } from "../patient/templates";
import { declineAction, executeAction } from "../patient/actions";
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
    await answer(t, cls ?? classifyAnswerHeuristic(t));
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
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {e.busy ? (
        <View style={[s.row, { alignItems: "center" }]}>
          <ActivityIndicator size="large" />
          <Text style={s.answerText}>Chwileczkę…</Text>
        </View>
      ) : (
        e.effects.map((eff, i) => <Effect key={`${eff.type}-${i}`} eff={eff} s={s} profile={profile} onCall={(a) => setCall(a)} />)
      )}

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
      return <Text style={[s.greeting, { fontSize: s.greeting.fontSize }]}>{eff.text}</Text>;
    case "remind": {
      const a = whereAmIGoing(profile, { ...ctx, activeTaskId: eff.taskId ?? getEscalation().state.taskId ?? null });
      return <Card s={s} text={a.text} source={citationsText(a.source, profile)} />;
    }
    case "suggest_route_home": {
      const a = routeHome(profile, ctx);
      return <Card s={s} text={`🏠 ${a.text}`} source={citationsText(a.source, profile)} />;
    }
    case "contact_caregiver": {
      const c = profile.contacts.find((x) => x.id === eff.contactId) ?? profile.contacts[0];
      if (!c) return null;
      return <BigButton s={s} title={`📞 Zadzwoń: ${c.name} (${c.relation})`} onPress={() => props.onCall({ type: "call_contact", args: { contactId: c.id } })} />;
    }
    case "queue_message": {
      const c = profile.contacts.find((x) => x.id === eff.contactId);
      // TODO(A4): prawdziwa kolejka SMS offline.
      return <Card s={s} text={`Nie ma teraz sieci. Gdy wróci, wyślę wiadomość${c ? ` do: ${c.name}` : ""}.`} />;
    }
    case "show_ice_card":
      return <IceCard s={s} profile={profile} />;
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

/** Prosta karta ICE (pełnoekranowa wersja z odczytem dla przechodnia: A4). */
function IceCard(props: { s: PatientStyles; profile: Profile }) {
  const { s, profile } = props;
  const home = profile.places.find((p) => p.kind === "home");
  const c = profile.contacts[0];
  const med = profile.medical;
  return (
    <View style={[s.answer, { borderLeftColor: pc.no, backgroundColor: "#fff4f4" }]}>
      <Text style={[s.answerText, { fontWeight: "800" }]}>
        Nazywam się {profile.identity.firstName} {profile.identity.lastName}.
      </Text>
      {!!med.conditions.length && <Text style={s.answerText}>Choroby: {med.conditions.join(", ")}.</Text>}
      {home && <Text style={s.answerText}>Mieszkam: {home.address}.</Text>}
      {c && (
        <Text style={s.answerText}>
          Proszę zadzwonić: {c.name} ({c.relation}), {c.phone}.
        </Text>
      )}
      {!!med.medications.length && <Text style={s.source}>Leki: {med.medications.map((m) => `${m.name} ${m.dose}`).join(", ")}</Text>}
      {!!med.allergies.length && <Text style={s.source}>Alergie: {med.allergies.join(", ")}</Text>}
    </View>
  );
}
