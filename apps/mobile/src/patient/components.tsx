import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import { confirmationPrompt, toLocalIso, type Action } from "@kotwica/core";
import { useAppState } from "../store/appStore";
import { say } from "../tts";
import { pc, type PatientStyles } from "./style";

export function BigButton(props: { s: PatientStyles; title: string; onPress: () => void; secondary?: boolean; color?: string; disabled?: boolean }) {
  const { s } = props;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      disabled={props.disabled}
      style={[s.bigButton, props.secondary && s.bigButtonSecondary, props.color ? { backgroundColor: props.color } : null, { flexGrow: 1, opacity: props.disabled ? 0.5 : 1 }]}
    >
      <Text style={[s.bigButtonText, props.secondary && s.bigButtonTextSecondary]}>{props.title}</Text>
    </Pressable>
  );
}

/**
 * Karta potwierdzenia zapisu / połączenia (SPEC §1 p. 3): „Zapisuję: … Zgadza się?”, czytana na głos.
 * Akcja wykonuje się dopiero po TAK.
 */
export function ConfirmCard(props: { s: PatientStyles; action: Action; onYes: () => void; onNo: () => void }) {
  const { profile } = useAppState();
  const text = confirmationPrompt(profile, props.action, toLocalIso(new Date()));
  useEffect(() => {
    say(text);
  }, [text]);
  const { s } = props;
  return (
    <View style={[s.answer, { borderLeftColor: pc.yes }]}>
      <Text style={s.answerText}>{text}</Text>
      <View style={s.row}>
        <BigButton s={s} title="TAK" color={pc.yes} onPress={props.onYes} />
        <BigButton s={s} title="NIE" color={pc.no} onPress={props.onNo} />
      </View>
    </View>
  );
}
