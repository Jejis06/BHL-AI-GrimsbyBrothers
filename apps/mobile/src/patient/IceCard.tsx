import { useState } from "react";
import { Modal, Pressable, SafeAreaView, ScrollView, Text, View } from "react-native";
import { createEvent, type Action } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, useAppState } from "../store/appStore";
import { say, stopSpeaking } from "../tts";
import { BigButton, ConfirmCard } from "./components";
import { declineAction, executeAction } from "./actions";
import { hideIceCard, useIceCardOpen } from "./iceStore";
import { patientStyles, pc, type PatientStyles } from "./style";
import { citationsText, iceCard } from "./templates";

/**
 * Pełnoekranowa karta ICE (SPEC §6 L4) — dla przechodnia albo ratownika.
 * Dane tylko z profilu; numery widoczne dużą czcionką, bo bez sieci ktoś może zadzwonić ze swojego telefonu.
 */
export function IceCardModal() {
  const open = useIceCardOpen();
  const { profile } = useAppState();
  const s = patientStyles(profile.preferences.fontScale);
  const [pending, setPending] = useState<Action | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const d = iceCard(profile);

  function readAloud() {
    say(d.speech, { force: true, loud: true });
    appendEvents([createEvent("prompt_shown", { text: d.speech, ice: true, loud: true, source: d.source, channel: "mobile" }, { now: nowIso() })]);
  }

  async function confirmCall() {
    if (!pending) return;
    const res = await executeAction(pending);
    setPending(null);
    setNote(res.message);
    say(res.message, { force: true });
  }

  function close() {
    stopSpeaking();
    setPending(null);
    setNote(null);
    hideIceCard();
  }

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: pc.bg }}>
        <ScrollView style={s.screen} contentContainerStyle={s.content}>
          <View style={{ backgroundColor: pc.no, borderRadius: 16, padding: 16, gap: 4 }}>
            <Text style={[s.greeting, { color: "#fff" }]}>Proszę o pomoc</Text>
            <Text style={[s.answerText, { color: "#fff" }]}>Karta osoby, która może potrzebować wsparcia.</Text>
          </View>

          <Row s={s} label="Nazywam się" value={d.fullName} big />
          {!!d.conditions.length && <Row s={s} label="Choroby" value={d.conditions.join(", ")} />}
          {d.homeAddress && <Row s={s} label="Mieszkam" value={d.homeAddress} />}

          <Text style={[s.answerText, { fontWeight: "800" }]}>Proszę zadzwonić do:</Text>
          {d.contacts.slice(0, 3).map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityLabel={`Zadzwoń: ${c.name}, ${c.relation}, ${c.phone}`}
              onPress={() => {
                setNote(null);
                setPending({ type: "call_contact", args: { contactId: c.id } });
              }}
              style={{ backgroundColor: pc.yes, borderRadius: 14, padding: 14 }}
            >
              <Text style={[s.bigButtonText, { textAlign: "left" }]}>
                📞 {c.name} ({c.relation})
              </Text>
              <Text style={[s.greeting, { color: "#fff" }]}>{c.phone}</Text>
            </Pressable>
          ))}
          {pending && (
            <ConfirmCard
              s={s}
              action={pending}
              onYes={confirmCall}
              onNo={() => {
                declineAction(pending);
                setPending(null);
              }}
            />
          )}
          {note && (
            <View style={s.answer}>
              <Text style={s.answerText}>{note}</Text>
            </View>
          )}

          {!!d.medications.length && <Row s={s} label="Leki" value={d.medications.join("; ")} />}
          {!!d.allergies.length && <Row s={s} label="Alergie" value={d.allergies.join(", ")} warn />}
          {d.bloodType && <Row s={s} label="Grupa krwi" value={d.bloodType} />}

          <BigButton s={s} title="🔊  Przeczytaj na głos" onPress={readAloud} />
          <Text style={s.source}>{citationsText(d.source, profile)}</Text>
          <BigButton s={s} title="Zamknij kartę" secondary onPress={close} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function Row(props: { s: PatientStyles; label: string; value: string; big?: boolean; warn?: boolean }) {
  const { s } = props;
  return (
    <View style={[s.answer, props.warn ? { borderLeftColor: pc.no } : null]}>
      <Text style={s.sub}>{props.label}</Text>
      <Text style={[props.big ? s.greeting : s.answerText, { fontWeight: "800" }]}>{props.value}</Text>
    </View>
  );
}
