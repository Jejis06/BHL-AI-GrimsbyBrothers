import { useRef, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { classifyIntent, type IntentResult } from "@kotwica/core";
import { Button, ProgressBar } from "../components";
import { colors, mb, ui } from "../ui";
import { deleteModel, downloadModel, isDownloaded } from "../llm/modelStore";
import { getClassifier, noteClassifyLatency, preferredEmbeddingModel, releaseEmbedding, startEmbedding, useEmbeddingStatus } from "../llm/embeddingProvider";
import { useAppState } from "../store/appStore";

const SAMPLES = ["nie wiem gdzie jestem", "boje sie", "chce do domu", "zadzwon do corki", "ide do ewy", "wszystko dobrze, ide do apteki"];

/** Ustawienia → Model w telefonie: model Tłumacza (embedding) + test klasyfikacji z czasem. */
export function InterpreterSection() {
  const { profile } = useAppState();
  const emb = useEmbeddingStatus();
  const [dl, setDl] = useState<{ written: number; total: number } | null>(null);
  const [text, setText] = useState(SAMPLES[0]!);
  const [res, setRes] = useState<IntentResult | null>(null);
  const [, refresh] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const spec = emb.status === "ready" ? emb.model : preferredEmbeddingModel();
  const have = isDownloaded(spec);

  async function download() {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setDl({ written: 0, total: spec.sizeBytes });
    try {
      await downloadModel(spec, (p) => setDl({ written: p.bytesWritten, total: p.totalBytes }), ctrl.signal);
      void startEmbedding(spec);
    } catch (e) {
      if (!ctrl.signal.aborted) Alert.alert("Pobieranie nieudane", e instanceof Error ? e.message : String(e));
    } finally {
      setDl(null);
      refresh((n) => n + 1);
    }
  }

  async function test(t: string) {
    const r = await classifyIntent(t, profile, getClassifier());
    noteClassifyLatency(r.latencyMs);
    setRes(r);
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={ui.h2}>Tłumacz (model embeddingowy)</Text>
      <View style={ui.card}>
        <Text style={[ui.text, { fontWeight: "600" }]}>{spec.label}</Text>
        <Text style={ui.muted}>
          {mb(spec.sizeBytes)} · {spec.repo} · pooling {spec.pooling}
        </Text>
        <Text style={ui.muted}>
          Stan: {emb.status}
          {emb.loadMs !== null ? ` · wczytanie ${(emb.loadMs / 1000).toFixed(1)} s` : ""}
          {emb.initMs !== null ? ` · ${emb.examples} przykładów w ${(emb.initMs / 1000).toFixed(1)} s` : ""}
          {emb.lastClassifyMs !== null ? ` · ostatnia klasyfikacja ${emb.lastClassifyMs} ms` : ""}
        </Text>
        {emb.error && <Text style={[ui.muted, { color: colors.err }]}>{emb.error}</Text>}
        {dl && <ProgressBar value={(dl.written / dl.total) * 100} />}
        <View style={ui.row}>
          {!have && !dl && spec.url !== "" && <Button title="Pobierz" onPress={download} />}
          {dl && <Button title="Anuluj" secondary onPress={() => abort.current?.abort()} />}
          {have && emb.status !== "ready" && <Button title="Wczytaj" onPress={() => void startEmbedding(spec)} disabled={emb.status === "loading"} />}
          {have && (
            <Button
              title="Usuń"
              secondary
              onPress={async () => {
                await releaseEmbedding();
                deleteModel(spec);
                refresh((n) => n + 1);
              }}
            />
          )}
        </View>
        <Text style={ui.muted}>Bez modelu Tłumacz działa na słowach kluczowych (core).</Text>
      </View>
      <View style={ui.row}>
        {SAMPLES.map((s) => (
          <Button key={s} title={s} secondary onPress={() => (setText(s), void test(s))} />
        ))}
      </View>
      <TextInput style={[ui.input, { minHeight: 0 }]} value={text} onChangeText={setText} autoCapitalize="none" />
      <Button title="Sprawdź intencję" onPress={() => void test(text)} />
      {res && (
        <View style={ui.card}>
          <Text style={ui.text}>
            intencja: <Text style={{ fontWeight: "700" }}>{res.intent}</Text> · {res.method} · pewność {res.confidence.toFixed(2)}
            {res.latencyMs !== undefined ? ` · ${res.latencyMs} ms` : ""}
          </Text>
          {(res.placeId || res.contactId) && (
            <Text style={ui.muted}>
              {res.placeId ? `miejsce: ${res.placeId} ` : ""}
              {res.contactId ? `kontakt: ${res.contactId}` : ""}
            </Text>
          )}
          {res.scores && <Text style={ui.mono}>{JSON.stringify(Object.fromEntries(Object.entries(res.scores).map(([k, v]) => [k, Math.round((v ?? 0) * 100) / 100])))}</Text>}
        </View>
      )}
    </View>
  );
}
