import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { startLlm } from "./src/llm/llmService";
import { startEmbedding } from "./src/llm/embeddingProvider";
import { initSync } from "./src/sync/syncService";
import { initStore, useAppState } from "./src/store/appStore";
import { stopSpeaking } from "./src/tts";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ChatScreen } from "./src/screens/ChatScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { pc } from "./src/patient/style";
import { Icon, type IconName } from "./src/patient/icons";
import { AlarmPanel, useAlarmActive } from "./src/decision/AlarmPanel";
import { getEscalation, initEscalation, processEscalation, startEscalationTicker } from "./src/decision/escalationService";
import { nowIso } from "./src/clock";
import { initNetwork, isOnline, onNetworkChange } from "./src/monitoring/network";
import { initOutbox } from "./src/patient/outbox";
import { IceCardModal } from "./src/patient/IceCard";
import { AppState } from "react-native";
import { MorningCheckIn } from "./src/monitoring/MorningCheckIn";
import { useCrisis } from "./src/crisis/crisisStore";
import { CrisisScreen } from "./src/crisis/CrisisScreen";
import { NavigatorScreen } from "./src/crisis/NavigatorScreen";
import { initMonitoringStore, setMonitoring, useMonitoring } from "./src/monitoring/locationStore";
import { evaluateNow, resumeMonitoring } from "./src/monitoring/monitoringService";
import { KIND_CHECKIN, onNotificationTap } from "./src/monitoring/notifications";

type Tab = "home" | "chat" | "settings";

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: "home", label: "Start", icon: "home" },
  { id: "chat", label: "Rozmowa", icon: "chat" },
  { id: "settings", label: "Ustawienia", icon: "settings" },
];

export default function App() {
  const { ready } = useAppState();
  const [tab, setTab] = useState<Tab>("home");
  const alarm = useAlarmActive();
  const { checkInOpen } = useMonitoring();

  useEffect(() => {
    // Model ładowany do pamięci od razu po starcie aplikacji (SPEC §6: LLM nie działa w tle).
    void startLlm();
    // Tłumacz (embedding) — mały model, ładowany od razu; bez niego core użyje słów kluczowych.
    void startEmbedding();
    // synchronizacja dopiero po wczytaniu profilu i dziennika (inaczej nadpisałaby profil domyślnym)
    void initStore().then(() => initSync());
    void initOutbox();
    startEscalationTicker();
    void initMonitoringStore().then(resumeMonitoring).then(() => evaluateNow());
    // Sieć → drabina (SPEC §6: brak sieci na L3 → L4). Na L0 tylko zapis stanu, bez pytania modelu.
    const networkInput = (online: boolean) =>
      void processEscalation({ type: "network", online, now: nowIso() }, getEscalation().state.level === 0 ? { foreground: false } : {});
    const offNet = onNetworkChange(networkInput);
    void Promise.all([initEscalation(), initNetwork()]).then(() => {
      if ((getEscalation().state.network ?? "online") !== (isOnline() ? "online" : "offline")) networkInput(isOnline());
    });
    // dotknięcie powiadomienia: alarm → ekran Start (panel alarmu), check-in → ekran porannego planu
    const offTap = onNotificationTap((kind) => {
      setTab("home");
      if (kind === KIND_CHECKIN) setMonitoring({ checkInOpen: true });
    });
    // powrót na pierwszy plan i co minutę: wyzwalacze zależne od czasu (T1, T3, T5)
    const sub = AppState.addEventListener("change", (s) => s === "active" && void evaluateNow());
    const g = globalThis as unknown as { __kotwicaMinute?: ReturnType<typeof setInterval> };
    if (g.__kotwicaMinute) clearInterval(g.__kotwicaMinute);
    g.__kotwicaMinute = setInterval(() => AppState.currentState === "active" && void evaluateNow(), 60_000);
    return () => {
      offTap();
      offNet();
      sub.remove();
    };
  }, []);

  const crisis = useCrisis();
  const crisisOpen = crisis.open;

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
            {/* Tryb kryzysowy (Tłumacz/Nawigator) ma pierwszeństwo przed alarmem i ekranami pacjenta. */}
            {crisisOpen && tab !== "settings" && (crisis.screen === "navigator" ? <NavigatorScreen /> : <CrisisScreen />)}
            {!crisisOpen && alarm && tab !== "settings" && <AlarmPanel />}
            {!crisisOpen && !alarm && checkInOpen && tab !== "settings" && <MorningCheckIn />}
            {!crisisOpen && !alarm && !checkInOpen && tab === "home" && <HomeScreen onOpenChat={() => go("chat")} />}
            {/* Rozmowa zostaje zamontowana: historia i oczekujące potwierdzenia nie znikają przy zmianie zakładki. */}
            <View style={{ flex: 1, display: tab === "chat" && !crisisOpen && !alarm && !checkInOpen ? "flex" : "none" }}>
              <ChatScreen />
            </View>
            {tab === "settings" && <SettingsScreen />}
            <IceCardModal />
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
            <Icon name={t.icon} size={18} color={tab === t.id ? pc.primary : pc.muted} />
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
  tabs: { flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 2, borderTopWidth: 1, borderTopColor: pc.line, backgroundColor: pc.bg },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 12, alignItems: "center", flexDirection: "row", justifyContent: "center", gap: 6 },
  tabActive: { backgroundColor: pc.mint },
  tabText: { fontSize: 15, color: pc.muted, fontWeight: "600" },
  tabTextActive: { color: pc.primary, fontWeight: "800" },
});
