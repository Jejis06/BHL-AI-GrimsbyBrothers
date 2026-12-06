import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { buildCrisisOptions, classifyIntent, createEvent, honorific, type CrisisOption, type IntentResult } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, useAppState } from "../store/appStore";
import { useNetwork } from "../monitoring/network";
import { getClassifier, noteClassifyLatency } from "../llm/embeddingProvider";
import { BigButton } from "../patient/components";
import { OutboxBanner } from "../patient/OutboxBanner";
import { patientStyles, pc } from "../patient/style";
import { Icon, type IconName } from "../patient/icons";
import { currentContext } from "../patient/templates";
import { executeAction } from "../patient/actions";
import { showIceCard } from "../patient/iceStore";
import { say, stopSpeaking } from "../tts";
import { closeCrisis, openNavigator, setCrisisIntent, useCrisis } from "./crisisStore";
import { sendLiaisonSms } from "./liaison";

const PHRASES = ["Nie wiem, gdzie jestem", "Boję się", "Chcę do domu", "Zadzwoń do córki", "Idę do Ewy", "Wszystko dobrze"];

const KIND_ICON: Record<CrisisOption["kind"], IconName> = { navigate: "navigation", call: "phone", sms: "message", ice: "shield", calm: "heart" };

/**
 * Tryb kryzysowy — Tłumacz (core: interpreter). Wypowiedź → intencja (embedding albo słowa kluczowe)
 * → 2–4 DUŻE opcje z zamkniętej listy (buildCrisisOptions). „Wróć do domu” jest zawsze widoczne.
 */
export function CrisisScreen() {
  const { profile } = useAppState();
  const net = useNetwork();
  const crisis = useCrisis();
  const s = patientStyles(profile.preferences.fontScale);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<IntentResult | null>(crisis.intent);
  const [note, setNote] = useState<string | null>(null);
  /** Po telefonie (z zasięgiem) — propozycja SMS-a z miejscem do tej samej osoby. */
  const [smsFor, setSmsFor] = useState<string | null>(null);
  const network = net.online ? "online" : "offline";
  const addr = profile.identity.preferredAddress;
  const home = profile.places.find((p) => p.kind === "home");

  const options = useMemo(
    () => buildCrisisOptions({ profile, context: currentContext(), ...(intent ? { intent } : {}), network }),
    [profile, intent, network],
  );

  // dziennik + TTS przy każdej nowej liście opcji
  const shownKey = options.map((o) => o.id).join("|");
  const lastShown = useRef("");
  useEffect(() => {
    if (lastShown.current === shownKey) return;
    const first = lastShown.current === "";
    lastShown.current = shownKey;
    appendEvents([createEvent("crisis_options_shown", { options: options.map((o) => o.id), intent: intent?.intent ?? null, network, channel: "mobile" }, { now: nowIso() })]);
    const intro = first && !intent ? `${addr}, jestem z ${honorific(profile) === "Pan" ? "Panem" : "Panią"}. ` : "";
    say(`${intro}Proszę wybrać: ${options.map((o) => o.label).join(". ")}.`);
  }, [shownKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function understand(words: string) {
    const t = words.trim();
    if (!t || busy) return;
    stopSpeaking();
    setBusy(true);
    setNote(null);
    try {
      const t0 = Date.now();
      const r = await classifyIntent(t, profile, getClassifier());
      const latencyMs = r.latencyMs ?? Date.now() - t0;
      noteClassifyLatency(latencyMs);
      appendEvents([
        createEvent("patient_answer", { text: t, mode: "crisis", channel: "mobile" }, { now: nowIso() }),
        createEvent("intent_classified", { intent: r.intent, method: r.method, confidence: Math.round(r.confidence * 100) / 100, latencyMs, channel: "mobile" }, { now: nowIso() }),
      ]);
      setIntent(r);
      setCrisisIntent(r, t);
    } finally {
      setBusy(false);
      setText("");
    }
  }

  // Słowa przekazane z ekranu alarmu („nie wiem, boję się”) → od razu do Tłumacza.
  useEffect(() => {
    if (crisis.words && !crisis.intent) void understand(crisis.words);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function sms(contactId?: string) {
    const res = await sendLiaisonSms({ ...(contactId ? { contactId } : {}), ...(intent ? { intent: intent.intent } : {}), words: crisis.words });
    const c = profile.contacts.find((x) => x.id === res.draft.contactId);
    const who = c?.name ?? "bliskiej osoby";
    const msg = res.queued ? `Nie ma teraz sieci. Wiadomość do: ${who} wyjdzie, gdy wróci zasięg.` : `Przygotowałem wiadomość do: ${who}. Proszę nacisnąć Wyślij.`;
    setSmsFor(null);
    setNote(msg);
    say(msg);
  }

  async function choose(o: CrisisOption) {
    stopSpeaking();
    appendEvents([createEvent("crisis_option_chosen", { optionId: o.id, kind: o.kind, channel: "mobile" }, { now: nowIso() })]);
    switch (o.kind) {
      case "navigate":
        if (o.placeId) openNavigator(o.placeId);
        return;
      case "call": {
        if (!o.contactId) return;
        const res = await executeAction({ type: "call_contact", args: { contactId: o.contactId } });
        setNote(res.message);
        setSmsFor(o.contactId);
        say(res.message);
        return;
      }
      case "sms": {
        await sms(o.contactId);
        return;
      }
      case "ice":
        showIceCard("patient");
        return;
      case "calm": {
        const msg = `${addr}, jest ${honorific(profile)} ${honorific(profile) === "Pani" ? "bezpieczna" : "bezpieczny"}. Proszę usiąść i oddychać spokojnie. Pokażę kartę dla osoby, która pomoże.`;
        setNote(msg);
        say(msg);
        showIceCard("patient");
        return;
      }
    }
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={[s.row, { justifyContent: "space-between", alignItems: "center" }]}>
        <Text style={[s.sub, { flex: 1 }]}>{net.online ? "Jest zasięg" : "Brak zasięgu — wszystko działa w telefonie"}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Zamknij" onPress={() => (stopSpeaking(), closeCrisis())} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, backgroundColor: pc.mint }}>
          <Icon name="close" size={18} color={pc.primary} />
          <Text style={[s.sub, { color: pc.primary, fontWeight: "700" }]}>Zamknij</Text>
        </Pressable>
      </View>
      <Text style={s.hero}>{intent ? "Rozumiem. Co robimy?" : `${addr}, co się dzieje?`}</Text>

      {busy && (
        <View style={[s.row, { alignItems: "center" }]}>
          <ActivityIndicator />
          <Text style={s.sub}>Chwileczkę…</Text>
        </View>
      )}

      {note && (
        <View style={s.answer}>
          <Text style={s.answerText}>{note}</Text>
        </View>
      )}
      {/* Sieć wróciła, a w kolejce czeka SMS sprzed chwili — przypomnienie także w trybie kryzysowym. */}
      {net.online && <OutboxBanner s={s} />}
      {smsFor && <BigButton s={s} icon="message" title={`Wyślij SMS z miejscem: ${profile.contacts.find((c) => c.id === smsFor)?.name.split(" ")[0] ?? ""}`} onPress={() => void sms(smsFor)} />}
      <View style={{ gap: 12 }}>
        {options.map((o, i) => (
          <Pressable
            key={o.id}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            onPress={() => void choose(o)}
            style={[s.listRow, i === 0 && { backgroundColor: pc.primary, borderColor: pc.primary }]}
          >
            <View style={[s.listIcon, { backgroundColor: i === 0 ? "rgba(255,255,255,0.16)" : pc.mint }]}>
              <Icon name={KIND_ICON[o.kind]} size={28} color={i === 0 ? "#fff" : pc.primary} />
            </View>
            <Text style={[s.listText, { fontSize: s.listText.fontSize - 2 }, i === 0 && { color: "#fff" }]}>{o.label}</Text>
            <Icon name="chevron" size={24} color={i === 0 ? "#fff" : pc.muted} />
          </Pressable>
        ))}
      </View>

      <Text style={[s.sub, { marginTop: 8 }]}>Proszę dotknąć albo napisać:</Text>
      <View style={[s.row, { flexWrap: "wrap" }]}>
        {PHRASES.map((p) => (
          <Pressable key={p} accessibilityRole="button" onPress={() => void understand(p)} style={{ paddingVertical: 12, paddingHorizontal: 16, borderRadius: 24, backgroundColor: pc.surface, borderWidth: 1.5, borderColor: pc.border }}>
            <Text style={[s.bigButtonText, s.bigButtonTextSecondary]}>{p}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[s.row, { alignItems: "flex-end" }]}>
        <TextInput style={[s.input, { flex: 1 }]} value={text} onChangeText={setText} placeholder="Własnymi słowami…" accessibilityLabel="Co się dzieje" />
        <View style={{ width: 110 }}>
          <BigButton s={s} title="Dalej" onPress={() => void understand(text)} disabled={!text.trim() || busy} />
        </View>
      </View>
      {intent && (
        <Text style={s.source}>
          Tłumacz: {intent.intent} · {intent.method === "embedding" ? "model w telefonie" : "słowa kluczowe"}
          {intent.latencyMs !== undefined ? ` · ${intent.latencyMs} ms` : ""}
        </Text>
      )}

      {/* Ręczny „Wróć do domu” — zawsze, niezależnie od modelu i opcji */}
      {home && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Wróć do domu"
          onPress={() => {
            appendEvents([createEvent("crisis_option_chosen", { optionId: `nav:${home.id}`, kind: "navigate", manual: true, channel: "mobile" }, { now: nowIso() })]);
            openNavigator(home.id);
          }}
          style={[s.bigButton, { backgroundColor: pc.mint, borderWidth: 1.5, borderColor: "#C9DDD0", paddingVertical: 22, marginTop: 8 }]}
        >
          <Icon name="home" size={30} color={pc.primary} />
          <Text style={[s.bigButtonText, { color: pc.primary, fontSize: s.greeting.fontSize }]}>Wróć do domu</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}
