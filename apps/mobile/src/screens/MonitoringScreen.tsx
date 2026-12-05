import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { formatDistancePl, haversineM, localTime, nearestPlace } from "@kotwica/core";
import { Button, ProgressBar } from "../components";
import { colors, ui } from "../ui";
import { useAppState } from "../store/appStore";
import { useEscalation } from "../decision/escalationService";
import { isSimulatedClock, nowIso } from "../clock";
import { useMonitoring } from "../monitoring/locationStore";
import { openMorningCheckIn, pickActiveTaskId, startMonitoring, stopMonitoring } from "../monitoring/monitoringService";
import { SIM_ROUTES, simulatePoint, startRoute, stopSimulation } from "../monitoring/simulation";

/** Ustawienia → Monitoring: włączanie, stan, symulacja lokalizacji (DEV) i trasy demo GPX. */
export function MonitoringScreen() {
  const { profile } = useAppState();
  const m = useMonitoring();
  const e = useEscalation();
  const [msg, setMsg] = useState<string | null>(null);
  const now = nowIso();
  const activeId = pickActiveTaskId(profile, now, e.state.taskId ?? null);
  const active = profile.tasks.find((t) => t.id === activeId);
  const near = m.last ? nearestPlace(profile.places, m.last) : null;
  const home = profile.places.find((p) => p.kind === "home");

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
      <Text style={ui.h2}>Monitoring</Text>
      <View style={ui.card}>
        <Text style={ui.text}>
          {m.enabled ? "Włączony" : "Wyłączony"} · uprawnienia: {m.permission}
        </Text>
        <Text style={ui.muted}>
          Czas: {localTime(now)} {isSimulatedClock() ? `(symulowany, ${now.slice(0, 10)})` : ""} · alarm L{e.state.level}
          {e.snoozedUntil ? ` · wyciszone do ${localTime(e.snoozedUntil)}` : ""}
        </Text>
        <Text style={ui.muted}>
          Lokalizacja ({m.source}):{" "}
          {m.last ? `${m.last.lat.toFixed(5)}, ${m.last.lng.toFixed(5)}${near ? ` · ${near.inside ? "w: " : "najbliżej: "}${near.place.name}` : ""}` : "brak"}
          {m.last && home ? ` · dom ${formatDistancePl(haversineM(m.last, home))}` : ""}
        </Text>
        <Text style={ui.muted}>
          Zadanie w toku: {active ? `${active.title} (${localTime(active.dueAt)})` : "brak"}
          {e.detour ? ` · objazd: ${e.detour.label ?? e.detour.address ?? e.detour.placeId}` : ""}
        </Text>
        <Text style={ui.muted}>Próbek w historii: {m.recent.length}</Text>
      </View>
      <View style={ui.row}>
        {m.enabled ? (
          <Button title="Wyłącz monitoring" secondary onPress={() => void stopMonitoring()} />
        ) : (
          <Button title="Włącz monitoring" onPress={async () => setMsg((await startMonitoring()).message)} />
        )}
        <Button title="Poranny check-in teraz" secondary onPress={() => void openMorningCheckIn(nowIso(), true)} />
      </View>
      {msg && <Text style={ui.muted}>{msg}</Text>}

      <Text style={ui.h2}>Symulowana lokalizacja (DEV)</Text>
      <Text style={ui.muted}>Zastępuje GPS. Wyzwalacze T1–T4 liczą się z tych próbek.</Text>
      <View style={ui.row}>
        {profile.places.map((p) => (
          <Button key={p.id} title={p.name} secondary onPress={() => void simulatePoint(p.lat, p.lng, p.name)} />
        ))}
        {home && (
          <Button title="Nieznane miejsce (~700 m)" secondary onPress={() => void simulatePoint(home.lat - 0.0063, home.lng + 0.002, "nieznane miejsce")} />
        )}
      </View>

      <Text style={ui.h2}>Trasy demo (GPX)</Text>
      {SIM_ROUTES.map((r) => {
        const on = m.sim.route === r.id;
        return (
          <View key={r.id} style={[ui.card, on && { borderWidth: 2, borderColor: colors.primary }]}>
            <Text style={[ui.text, { fontWeight: "600" }]}>{r.name}</Text>
            <Text style={ui.muted}>{r.desc}</Text>
            {on && <ProgressBar value={(m.sim.index / Math.max(1, m.sim.total)) * 100} />}
            {on && (
              <Text style={ui.muted}>
                {m.sim.index}/{m.sim.total} {m.sim.running ? "· odtwarzam (30×)" : "· koniec trasy"}
              </Text>
            )}
            <Button title={on && m.sim.running ? "Odtwarzam…" : "Odtwórz (30×)"} secondary disabled={on && m.sim.running} onPress={() => startRoute(r)} />
          </View>
        );
      })}
      {m.sim.route && <Button title="Zakończ symulację (wróć do GPS i czasu rzeczywistego)" onPress={stopSimulation} />}
    </ScrollView>
  );
}
