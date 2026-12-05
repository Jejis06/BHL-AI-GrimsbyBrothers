import { useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import type { LLMProviderId } from "@kotwica/core";
import { Button, StatusBadge } from "../components";
import { useLlmStatus } from "../llm/llmService";
import { resetProfile, setGeminiKey, updateSettings, useAppState } from "../store/appStore";
import { colors, ui } from "../ui";
import { ModelScreen } from "./ModelScreen";
import { TestScreen } from "./TestScreen";
import { DecisionTestScreen } from "./DecisionTestScreen";
import { MonitoringScreen } from "./MonitoringScreen";

const PROVIDERS: { id: LLMProviderId; label: string; note: string }[] = [
  { id: "local", label: "Telefon (lokalny model)", note: "Bielik w telefonie, działa bez internetu." },
  { id: "ollama-lan", label: "Komputer w domu (Ollama)", note: "Mac w tej samej sieci Wi-Fi: OLLAMA_HOST=0.0.0.0 ollama serve." },
  { id: "gemini", label: "Gemini (awaryjnie)", note: "Chmura, tylko dane syntetyczne. Wymaga klucza API." },
];

type Sub = "main" | "model" | "test" | "decision" | "monitoring";

/** Ustawienia (dla opiekuna / dewelopera): provider, model, TTS, narzędzia testowe. */
export function SettingsScreen() {
  const { settings, hasGeminiKey, events, profile } = useAppState();
  const llm = useLlmStatus();
  const [sub, setSub] = useState<Sub>("main");
  const [url, setUrl] = useState(settings.ollamaUrl);
  const [model, setModel] = useState(settings.ollamaModel);
  const [key, setKey] = useState("");

  if (sub !== "main") {
    return (
      <View style={ui.screen}>
        <View style={{ padding: 16, paddingBottom: 0 }}>
          <Button title="← Ustawienia" secondary onPress={() => setSub("main")} />
        </View>
        {sub === "model" ? <ModelScreen /> : sub === "test" ? <TestScreen /> : sub === "monitoring" ? <MonitoringScreen /> : <DecisionTestScreen />}
      </View>
    );
  }

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <Text style={ui.h2}>Model językowy</Text>
      {PROVIDERS.map((p) => {
        const active = settings.provider === p.id;
        return (
          <Pressable
            key={p.id}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            onPress={() => updateSettings({ provider: p.id })}
            style={[ui.card, active && { borderWidth: 2, borderColor: colors.primary }]}
          >
            <Text style={[ui.text, { fontWeight: "600" }]}>
              {active ? "◉" : "○"} {p.label}
            </Text>
            <Text style={ui.muted}>{p.note}</Text>
          </Pressable>
        );
      })}
      <Text style={ui.muted}>Gdy wybrany nie odpowiada: telefon → komputer → Gemini → tryb zapasowy.</Text>

      <StatusBadge s={llm} />
      <View style={ui.row}>
        <Button title="Model w telefonie" secondary onPress={() => setSub("model")} />
        <Button title="Test LLM" secondary onPress={() => setSub("test")} />
        <Button title="Model decyzyjny (test)" secondary onPress={() => setSub("decision")} />
        <Button title="Monitoring i symulacja" secondary onPress={() => setSub("monitoring")} />
      </View>

      <Text style={ui.h2}>Ollama (komputer w domu)</Text>
      <TextInput style={[ui.input, { minHeight: 0 }]} value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} placeholder="http://192.168.1.10:11434" />
      <TextInput style={[ui.input, { minHeight: 0 }]} value={model} onChangeText={setModel} autoCapitalize="none" autoCorrect={false} />
      <Button
        title="Zapisz adres i model"
        secondary
        disabled={url === settings.ollamaUrl && model === settings.ollamaModel}
        onPress={() => updateSettings({ ollamaUrl: url.trim(), ollamaModel: model.trim() })}
      />

      <Text style={ui.h2}>Gemini (awaryjnie)</Text>
      <Text style={ui.muted}>{hasGeminiKey ? "Klucz zapisany w bezpiecznym schowku." : "Brak klucza."}</Text>
      <TextInput style={[ui.input, { minHeight: 0 }]} value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" placeholder="Klucz API" />
      <View style={ui.row}>
        <Button
          title="Zapisz klucz"
          secondary
          disabled={!key.trim()}
          onPress={async () => {
            await setGeminiKey(key.trim());
            setKey("");
          }}
        />
        {hasGeminiKey && <Button title="Usuń klucz" secondary onPress={() => setGeminiKey(null)} />}
      </View>

      <Text style={ui.h2}>Mowa</Text>
      <View style={ui.row}>
        <Switch value={settings.ttsEnabled} onValueChange={(v) => updateSettings({ ttsEnabled: v })} />
        <Text style={ui.text}>Czytaj odpowiedzi na głos (pl-PL)</Text>
      </View>

      <Text style={ui.h2}>Dane</Text>
      <Text style={ui.muted}>
        Profil: {profile.identity.firstName} {profile.identity.lastName}, wersja {profile.version}, zadań {profile.tasks.length}. Dziennik: {events.length}{" "}
        zdarzeń.
      </Text>
      <Button
        title="Przywróć profil startowy"
        secondary
        onPress={() =>
          Alert.alert("Przywrócić profil startowy?", "Zadania dodane w telefonie znikną. Dziennik zostaje.", [
            { text: "Anuluj", style: "cancel" },
            { text: "Przywróć", style: "destructive", onPress: resetProfile },
          ])
        }
      />
    </ScrollView>
  );
}
