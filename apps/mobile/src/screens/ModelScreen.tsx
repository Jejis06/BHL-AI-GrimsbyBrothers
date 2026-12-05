import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { Button, ProgressBar, StatusBadge } from "../components";
import { MODELS, type ModelSpec } from "../llm/models";
import { deleteModel, downloadModel, getSelectedModel, isDownloaded, setSelectedModel } from "../llm/modelStore";
import { startLlm, unloadLlm, useLlmStatus } from "../llm/llmService";
import { colors, mb, ui } from "../ui";
import { InterpreterSection } from "./InterpreterSection";

/** Pobieranie modelu przy pierwszym uruchomieniu + wybór i ładowanie. */
export function ModelScreen() {
  const llm = useLlmStatus();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<{ id: string; written: number; total: number } | null>(null);
  const [, refresh] = useState(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    getSelectedModel().then((m) => setSelectedId(m.id));
  }, []);

  async function download(spec: ModelSpec) {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setDownloading({ id: spec.id, written: 0, total: spec.sizeBytes });
    try {
      await downloadModel(spec, (p) => setDownloading({ id: spec.id, written: p.bytesWritten, total: p.totalBytes }), ctrl.signal);
      select(spec);
    } catch (e) {
      if (!ctrl.signal.aborted) Alert.alert("Pobieranie nieudane", e instanceof Error ? e.message : String(e));
    } finally {
      abort.current = null;
      setDownloading(null);
      refresh((n) => n + 1);
    }
  }

  function select(spec: ModelSpec) {
    setSelectedModel(spec);
    setSelectedId(spec.id);
    void startLlm(spec);
  }

  async function remove(spec: ModelSpec) {
    const wasActive = llm.model?.id === spec.id;
    if (wasActive) await unloadLlm();
    deleteModel(spec);
    // startLlm bez pliku ustawia status "no-model" → UI pokazuje tryb zapasowy (MockProvider).
    if (wasActive) await startLlm(spec);
    refresh((n) => n + 1);
  }

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
      <StatusBadge s={llm} />
      <Text style={ui.muted}>
        {llm.isSimulator ? "Symulator: obliczenia na CPU (bez Metala)." : "Urządzenie fizyczne: Metal."} RAM urządzenia:{" "}
        {mb(llm.deviceRamBytes)}.
      </Text>
      {MODELS.map((spec) => {
        const have = isDownloaded(spec);
        const dl = downloading?.id === spec.id ? downloading : null;
        const active = selectedId === spec.id;
        const blocked = llm.isSimulator && !spec.cpuSafe;
        return (
          <View key={spec.id} style={[ui.card, active && { borderWidth: 2, borderColor: colors.primary }]}>
            <Text style={ui.h2}>{spec.label}</Text>
            <Text style={ui.muted}>
              {mb(spec.sizeBytes)} · {spec.repo}
            </Text>
            <Text style={ui.muted}>{spec.note}</Text>
            {dl && (
              <>
                <ProgressBar value={(dl.written / dl.total) * 100} />
                <Text style={ui.muted}>
                  {mb(dl.written)} / {mb(dl.total)} ({((dl.written / dl.total) * 100).toFixed(0)}%)
                </Text>
              </>
            )}
            <View style={ui.row}>
              {!have && !dl && (
                <Button title="Pobierz" onPress={() => download(spec)} disabled={!!downloading} />
              )}
              {dl && <Button title="Anuluj" secondary onPress={() => abort.current?.abort()} />}
              {have && (
                <Button
                  title={active && llm.status === "ready" ? "Załadowany" : "Użyj"}
                  onPress={() => select(spec)}
                  disabled={blocked || llm.status === "loading"}
                />
              )}
              {have && <Button title="Usuń" secondary onPress={() => remove(spec)} />}
            </View>
            {blocked && <Text style={[ui.muted, { color: colors.warn }]}>Niedostępny w symulatorze.</Text>}
          </View>
        );
      })}
      <Text style={ui.muted}>Model zostaje w katalogu dokumentów aplikacji. Po pobraniu wszystko działa offline.</Text>
      <InterpreterSection />
    </ScrollView>
  );
}
