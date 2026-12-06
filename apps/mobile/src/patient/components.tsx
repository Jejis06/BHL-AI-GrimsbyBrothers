import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import { confirmationPrompt, type Action } from "@kotwica/core";
import { nowIso } from "../clock";
import { useAppState } from "../store/appStore";
import { say } from "../tts";
import { pc, type PatientStyles } from "./style";
import { Icon, type IconName } from "./icons";

export function BigButton(props: {
  s: PatientStyles;
  title: string;
  onPress: () => void;
  secondary?: boolean;
  color?: string;
  disabled?: boolean;
  icon?: IconName;
  /** „sand” = ciepły przycisk pomocy (Pomóż mi, karta ICE). */
  tone?: "sand" | "mint";
}) {
  const { s } = props;
  const tone = props.tone === "sand" ? { bg: pc.sand, fg: pc.sandText } : props.tone === "mint" ? { bg: pc.mint, fg: pc.primary } : null;
  const fg = tone?.fg ?? (props.secondary ? pc.text : pc.primaryText);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      disabled={props.disabled}
      style={[s.bigButton, props.secondary && s.bigButtonSecondary, props.color ? { backgroundColor: props.color } : null, tone ? { backgroundColor: tone.bg } : null, { flexGrow: 1, opacity: props.disabled ? 0.5 : 1 }]}
    >
      {props.icon && <Icon name={props.icon} color={fg} size={Math.round(s.bigButtonText.fontSize * 1.25)} />}
      <Text style={[s.bigButtonText, { color: fg, flexShrink: 1 }]}>{props.title}</Text>
    </Pressable>
  );
}

/**
 * Karta potwierdzenia zapisu / połączenia (SPEC §1 p. 3): „Zapisuję: … Zgadza się?”, czytana na głos.
 * Akcja wykonuje się dopiero po TAK.
 */
export function ConfirmCard(props: { s: PatientStyles; action: Action; onYes: () => void; onNo: () => void }) {
  const { profile } = useAppState();
  const text = confirmationPrompt(profile, props.action, nowIso());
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
