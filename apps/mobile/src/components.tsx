import { Pressable, Text, View } from "react-native";
import { colors, ui } from "./ui";
import type { LlmState } from "./llm/llmService";

export function Button(props: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      disabled={props.disabled}
      style={[ui.button, props.secondary && ui.buttonSecondary, props.disabled && { opacity: 0.4 }]}
    >
      <Text style={[ui.buttonText, props.secondary && ui.buttonTextSecondary]}>{props.title}</Text>
    </Pressable>
  );
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <View style={ui.progressTrack}>
      <View style={[ui.progressFill, { width: `${Math.max(0, Math.min(100, value))}%` }]} />
    </View>
  );
}

const LABEL: Record<LlmState["status"], [string, string]> = {
  idle: ["Model nieuruchomiony", colors.muted],
  "no-model": ["Brak pobranego modelu — tryb zapasowy", colors.warn],
  loading: ["Ładowanie modelu…", colors.warn],
  ready: ["Model lokalny gotowy", colors.ok],
  error: ["Model niedostępny — tryb zapasowy", colors.err],
};

export function StatusBadge({ s }: { s: LlmState }) {
  const [label, color] = LABEL[s.status];
  return (
    <View style={[ui.card, { borderLeftWidth: 4, borderLeftColor: color }]}>
      <Text style={[ui.text, { color, fontWeight: "600" }]}>
        {label}
        {s.status === "loading" ? ` ${Math.round(s.loadProgress)}%` : ""}
      </Text>
      {s.model && <Text style={ui.muted}>{s.model.label}</Text>}
      {s.info && (
        <Text style={ui.muted}>
          {s.info.gpu ? "Metal (GPU)" : `CPU${s.info.reasonNoGPU ? ` — ${s.info.reasonNoGPU}` : ""}`} · ładowanie{" "}
          {(s.info.loadMs / 1000).toFixed(1)} s · n_ctx {s.info.nCtx}
        </Text>
      )}
      {s.error && <Text style={[ui.muted, { color: colors.err }]}>{s.error}</Text>}
    </View>
  );
}
