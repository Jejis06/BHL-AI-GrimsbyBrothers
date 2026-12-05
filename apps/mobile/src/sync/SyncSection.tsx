import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Button } from "../components";
import { colors, ui } from "../ui";
import { pairFromText, syncNow, unpair, useSync } from "./syncService";

/** Ustawienia: parowanie z komputerem opiekuna (wklejony tekst z kodu QR) i stan synchronizacji. */
export function SyncSection() {
  const sync = useSync();
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);

  return (
    <View style={{ gap: 8 }}>
      <Text style={ui.h2}>Synchronizacja z komputerem opiekuna</Text>
      {sync.paired ? (
        <>
          <Text style={ui.muted}>Połączono z: {sync.paired.url}</Text>
          <Text style={ui.text}>Ostatnia synchronizacja: {sync.lastSyncAt ? sync.lastSyncAt.slice(0, 16).replace("T", " ") : "jeszcze nie było"}</Text>
          {!!sync.lastResult && <Text style={ui.muted}>{sync.lastResult}</Text>}
          {!!sync.lastError && <Text style={[ui.muted, { color: colors.warn }]}>{sync.lastError}</Text>}
          <View style={ui.row}>
            <Button title={sync.running ? "Synchronizuję…" : "Synchronizuj teraz"} onPress={() => void syncNow()} disabled={sync.running} />
            <Button title="Rozłącz" secondary onPress={() => void unpair()} />
          </View>
        </>
      ) : (
        <>
          <Text style={ui.muted}>Wklej treść kodu QR z panelu opiekuna (npm run agent:serve). Telefon działa też bez tego.</Text>
          <TextInput
            style={[ui.input, { minHeight: 0 }]}
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder='{"app":"kotwica","apiVersion":1,"url":"http://…:8787","token":"…"}'
          />
          {!!err && <Text style={[ui.muted, { color: colors.warn }]}>{err}</Text>}
          <Button
            title="Sparuj"
            disabled={!text.trim()}
            onPress={async () => {
              const e = await pairFromText(text);
              setErr(e);
              if (!e) setText("");
            }}
          />
        </>
      )}
    </View>
  );
}
