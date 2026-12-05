import { useEffect, useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { APP_NAME, getIdentity, toLocalIso } from "@kotwica/core";
import { demoProfile } from "./src/profile";
import { startLlm } from "./src/llm/llmService";
import { ModelScreen } from "./src/screens/ModelScreen";
import { TestScreen } from "./src/screens/TestScreen";
import { colors } from "./src/ui";

type Tab = "model" | "test";

export default function App() {
  const [tab, setTab] = useState<Tab>("model");
  const identity = getIdentity({ profile: demoProfile, context: { now: toLocalIso(new Date()) } });

  // Model ładowany do pamięci od razu po starcie aplikacji (SPEC §6: LLM nie działa w tle).
  useEffect(() => {
    void startLlm();
  }, []);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.brand}>{APP_NAME}</Text>
        <Text style={styles.greeting}>Dzień dobry, {identity.data.preferredAddress}.</Text>
      </View>
      <View style={styles.tabs}>
        {(["model", "test"] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabActive]}>
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>{t === "model" ? "Model" : "Test LLM"}</Text>
          </Pressable>
        ))}
      </View>
      {tab === "model" ? <ModelScreen /> : <TestScreen />}
      <StatusBar style="auto" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 16, paddingTop: 8 },
  brand: { fontSize: 14, color: colors.muted },
  greeting: { fontSize: 22, fontWeight: "700", color: colors.text },
  tabs: { flexDirection: "row", gap: 8, padding: 16, paddingBottom: 0 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: "#e4e8ef", alignItems: "center" },
  tabActive: { backgroundColor: colors.primary },
  tabText: { fontSize: 16, color: colors.text, fontWeight: "600" },
  tabTextActive: { color: "#fff" },
});
