import { useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Switch, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { createEvent, runAgentTurn, type Action, type ChatMessage } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, getAppState, updateSettings, useAppState } from "../store/appStore";
import { resolveChatProvider, toolStrategyFor, PROVIDER_LABEL } from "../llm/chatProvider";
import { say, stopSpeaking } from "../tts";
import { BigButton, ConfirmCard } from "../patient/components";
import { patientStyles, pc } from "../patient/style";
import { citationsText, currentContext } from "../patient/templates";
import { declineAction, executeAction } from "../patient/actions";
import { isContentless, isEcho, LOCAL_PROMPT_OPTIONS } from "../llm/quality";

interface Bubble {
  id: number;
  role: "user" | "agent";
  text: string;
  sources?: string[];
  meta?: string;
}

/** Ile ostatnich wiadomości historii wysyłać do modelu (mały kontekst na telefonie). */
const HISTORY_LIMIT = 6;

/** Rozmowa z agentem: runAgentTurn z core, cytowania, TTS, potwierdzanie akcji. */
export function ChatScreen() {
  const { profile, settings } = useAppState();
  const s = patientStyles(profile.preferences.fontScale);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [queue, setQueue] = useState<Action[]>([]);
  const [showIce, setShowIce] = useState(false);
  const history = useRef<ChatMessage[]>([]);
  const nextId = useRef(1);
  const scroll = useRef<ScrollViewInstance>(null);

  const push = (b: Omit<Bubble, "id">) => setBubbles((prev) => [...prev, { ...b, id: nextId.current++ }]);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    stopSpeaking();
    push({ role: "user", text });
    setBusy(true);
    appendEvents([createEvent("patient_answer", { text, channel: "mobile" }, { now: nowIso() })]);
    try {
      const provider = await resolveChatProvider();
      const { profile: p, events } = getAppState();
      const local = provider.id === "local";
      const res = await runAgentTurn(provider, p, currentContext(), history.current.slice(-HISTORY_LIMIT), text, {
        mode: "chat",
        toolStrategy: toolStrategyFor(provider),
        channel: "mobile",
        // Model w telefonie: krótszy prompt (prefill to większość czasu odpowiedzi).
        ...(local ? LOCAL_PROMPT_OPTIONS : { eventLog: events.slice(-50) }),
      });
      // Historia tylko z wypowiedzi (bez wklejonych wyników narzędzi), żeby prompt nie rósł z każdą turą.
      history.current = res.history.filter((m) => (m.role === "user" || m.role === "assistant") && !m.toolCalls?.length);
      appendEvents(res.events);
      // Mały model potrafi odbić pytanie albo zwrócić pusty tekst — pacjent tego nie słyszy.
      if (isEcho(res.response.say, text) || isContentless(res.response.say)) {
        appendEvents([createEvent("llm_call", { provider: provider.id, latencyMs: 0, rejected: "echo_or_empty", say: res.response.say, channel: "mobile" }, { now: nowIso() })]);
        const msg = `${p.identity.preferredAddress}, nie zrozumiałem pytania. Proszę zapytać inaczej albo wybrać kafelek na ekranie Start.`;
        push({ role: "agent", text: msg, meta: `${PROVIDER_LABEL[provider.id]} · odpowiedź odrzucona` });
        say(msg);
        return;
      }
      const secs = res.events.find((e) => e.type === "llm_call")?.payload as { latencyMs?: number } | undefined;
      push({
        role: "agent",
        text: res.response.say,
        sources: res.response.citations,
        meta: `${PROVIDER_LABEL[provider.id]}${secs?.latencyMs ? ` · ${(secs.latencyMs / 1000).toFixed(1)} s` : ""}${res.fallback ? " · szablon" : ""}`,
      });
      const toConfirm: Action[] = [];
      for (const v of res.actions) {
        if (!v.ok) continue;
        if (v.requiresConfirmation) toConfirm.push(v.action);
        else if (v.action.type === "show_ice_card") setShowIce(true);
        else await executeAction(v.action);
      }
      // Przy zapisie na głos czytamy tylko kartę potwierdzenia (bez dublowania pytania modelu).
      if (!toConfirm.length) say(res.response.say);
      setQueue((q) => [...q, ...toConfirm]);
    } catch (e) {
      // Nie straszymy pacjenta komunikatem technicznym; szczegóły w dzienniku.
      appendEvents([createEvent("llm_call", { provider: "unknown", latencyMs: 0, error: e instanceof Error ? e.message : String(e), channel: "mobile" }, { now: nowIso() })]);
      const first = profile.contacts[0];
      const msg = first ? `Nie udało mi się teraz odpowiedzieć. Możemy zadzwonić do: ${first.name}.` : "Nie udało mi się teraz odpowiedzieć.";
      push({ role: "agent", text: msg });
      say(msg);
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
  }

  const current = queue[0];
  async function onYes() {
    if (!current) return;
    setQueue((q) => q.slice(1));
    const res = await executeAction(current);
    push({ role: "agent", text: res.message });
    say(res.message);
  }
  function onNo() {
    if (!current) return;
    setQueue((q) => q.slice(1));
    declineAction(current);
    const msg = "Dobrze, nie zapisuję.";
    push({ role: "agent", text: msg });
    say(msg);
  }

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={80}>
      <ScrollView ref={scroll} style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={[s.row, { alignItems: "center", justifyContent: "space-between" }]}>
          <Text style={s.sub}>Czytanie na głos</Text>
          <Switch
            value={settings.ttsEnabled}
            onValueChange={(v) => {
              if (!v) stopSpeaking();
              updateSettings({ ttsEnabled: v });
            }}
          />
        </View>
        {bubbles.length === 0 && <Text style={s.sub}>Proszę napisać pytanie, np. „Co mam dziś zaplanowane?”.</Text>}
        {bubbles.map((b) =>
          b.role === "user" ? (
            <View key={b.id} style={s.bubbleUser}>
              <Text style={s.bubbleText}>{b.text}</Text>
            </View>
          ) : (
            <View key={b.id} style={s.bubbleAgent}>
              <Text style={s.bubbleText}>{b.text}</Text>
              {!!b.sources?.length && <Text style={s.source}>{citationsText(b.sources, profile)}</Text>}
              {b.meta && <Text style={[s.source, { opacity: 0.7 }]}>{b.meta}</Text>}
            </View>
          ),
        )}
        {busy && (
          <View style={[s.row, { alignItems: "center" }]}>
            <ActivityIndicator />
            <Text style={s.sub}>Chwileczkę…</Text>
          </View>
        )}
        {current && <ConfirmCard s={s} action={current} onYes={onYes} onNo={onNo} />}
        {showIce && (
          // TODO(A4): pełnoekranowa karta ICE.
          <View style={[s.answer, { borderLeftColor: pc.no }]}>
            <Text style={s.answerText}>
              Nazywam się {profile.identity.firstName} {profile.identity.lastName}. Proszę zadzwonić do:{" "}
              {profile.contacts[0] ? `${profile.contacts[0].name}, ${profile.contacts[0].phone}` : "—"}.
            </Text>
            <BigButton s={s} title="Zamknij" secondary onPress={() => setShowIce(false)} />
          </View>
        )}
      </ScrollView>
      <View style={[s.content, { paddingTop: 8, flexDirection: "row", alignItems: "flex-end", gap: 10 }]}>
        <TextInput
          style={[s.input, { flex: 1 }]}
          value={input}
          onChangeText={setInput}
          placeholder="Napisz wiadomość…"
          multiline
          editable={!busy}
          accessibilityLabel="Wiadomość"
        />
        <View style={{ width: 110 }}>
          <BigButton s={s} title="Wyślij" onPress={send} disabled={busy || !input.trim()} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
