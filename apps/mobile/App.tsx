import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { startLlm } from "./src/llm/llmService";
import { initStore, useAppState } from "./src/store/appStore";
import { stopSpeaking } from "./src/tts";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ChatScreen } from "./src/screens/ChatScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { pc } from "./src/patient/style";
import { AlarmPanel, useAlarmActive } from "./src/decision/AlarmPanel";
import { initEscalation, startEscalationTicker } from "./src/decision/escalationService";

type Tab = "home" | "chat" | "settings";

const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Start" },
  { id: "chat", label: "Rozmowa" },
  { id: "settings", label: "Ustawienia" },
];

export default function App() {
  const { ready } = useAppState();
  const [tab, setTab] = useState<Tab>("home");
  const alarm = useAlarmActive();

  useEffect(() => {
    void initStore();
    void initEscalation();
    startEscalationTicker();
    // Model ładowany do pamięci od razu po starcie aplikacji (SPEC §6: LLM nie działa w tle).
    void startLlm();
  }, []);

  const go = (t: Tab) => {
    stopSpeaking();
    setTab(t);
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={{ flex: 1 }}>
        {!ready ? (
          <ActivityIndicator style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* Alarm drabiny zastępuje ekrany pacjenta; Ustawienia (opiekun) zostają dostępne. */}
            {alarm && tab !== "settings" && <AlarmPanel />}
            {!alarm && tab === "home" && <HomeScreen onOpenChat={() => go("chat")} />}
            {/* Rozmowa zostaje zamontowana: historia i oczekujące potwierdzenia nie znikają przy zmianie zakładki. */}
            <View style={{ flex: 1, display: tab === "chat" && !alarm ? "flex" : "none" }}>
              <ChatScreen />
            </View>
            {tab === "settings" && <SettingsScreen />}
          </>
        )}
      </View>
      <View style={styles.tabs} accessibilityRole="tablist">
        {TABS.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.id }}
            onPress={() => go(t.id)}
            style={[styles.tab, tab === t.id && styles.tabActive]}
          >
            <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <StatusBar style="dark" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: pc.bg },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4, borderTopWidth: 1, borderTopColor: "#d0d6df" },
  tab: { flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: "#e4e8ef", alignItems: "center" },
  tabActive: { backgroundColor: pc.primary },
  tabText: { fontSize: 17, color: pc.text, fontWeight: "700" },
  tabTextActive: { color: "#fff" },
});
