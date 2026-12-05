import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { createEvent, type Action } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, useAppState } from "../store/appStore";
import { say } from "../tts";
import { BigButton, ConfirmCard } from "../patient/components";
import { patientStyles, pc } from "../patient/style";
import { HomeCompass } from "../patient/HomeCompass";
import { openCrisis } from "../crisis/crisisStore";
import { OutboxBanner } from "../patient/OutboxBanner";
import { showIceCard } from "../patient/iceStore";
import { citationsText, currentContext, routeHome, whereAmIGoing, whoAmI, type TileAnswer } from "../patient/templates";
import { declineAction, executeAction } from "../patient/actions";

type Tile = "who" | "where" | "home" | "call";

const TILES: { id: Tile; icon: string; label: string }[] = [
  { id: "who", icon: "👤", label: "Kim jestem" },
  { id: "where", icon: "📍", label: "Dokąd idę" },
  { id: "home", icon: "🏠", label: "Wróć do domu" },
  { id: "call", icon: "📞", label: "Zadzwoń" },
];

/** Ekran główny pacjenta: 4 kafelki działające bez LLM (szablony + narzędzia core). */
export function HomeScreen(props: { onOpenChat: () => void }) {
  const { profile } = useAppState();
  const s = patientStyles(profile.preferences.fontScale);
  const [tile, setTile] = useState<Tile | null>(null);
  const [answer, setAnswer] = useState<TileAnswer | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  // Odpowiedź pojawia się pod kafelkami — przewijamy do niej.
  const scrollDown = () => setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);

  function open(t: Tile) {
    setTile(t);
    setPending(null);
    const ctx = currentContext();
    const a = t === "who" ? whoAmI(profile, ctx) : t === "where" ? whereAmIGoing(profile, ctx) : t === "home" ? routeHome(profile, ctx) : null;
    const text = a?.text ?? "Do kogo zadzwonić?";
    setAnswer(a);
    say(text);
    appendEvents([createEvent("prompt_shown", { text, tile: t, source: a?.source ?? [], channel: "mobile" }, { now: nowIso() })]);
    scrollDown();
  }

  async function confirmCall() {
    if (!pending) return;
    const res = await executeAction(pending);
    setPending(null);
    setAnswer({ text: res.message, source: [] });
    say(res.message);
  }

  return (
    <ScrollView ref={scroll} style={s.screen} contentContainerStyle={s.content}>
      <Text style={s.greeting}>Dzień dobry, {profile.identity.preferredAddress}.</Text>
      <OutboxBanner s={s} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Pomóż mi"
        onPress={() => openCrisis("home")}
        style={[s.bigButton, { backgroundColor: pc.no, paddingVertical: 24 }]}
      >
        <Text style={[s.bigButtonText, { fontSize: s.greeting.fontSize }]}>🆘 Pomóż mi</Text>
      </Pressable>
      <View style={s.grid}>
        {TILES.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={t.label}
            onPress={() => open(t.id)}
            style={[s.tile, tile === t.id && { borderWidth: 4, borderColor: "#000" }]}
          >
            <Text style={s.tileIcon}>{t.icon}</Text>
            <Text style={s.tileText}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      {tile === "home" ? (
        <HomeCompass s={s} profile={profile} />
      ) : (
        answer && (
          <View style={s.answer}>
            <Text style={s.answerText}>{answer.text}</Text>
            {answer.source.length > 0 && <Text style={s.source}>{citationsText(answer.source, profile)}</Text>}
          </View>
        )
      )}

      {tile === "call" && !pending && (
        <View style={{ gap: 10 }}>
          {!answer && <Text style={s.answerText}>Do kogo zadzwonić?</Text>}
          {profile.contacts.map((c) => (
            <BigButton
              key={c.id}
              s={s}
              title={`${c.name} — ${c.relation}`}
              onPress={() => {
                setPending({ type: "call_contact", args: { contactId: c.id } });
                scrollDown();
              }}
            />
          ))}
        </View>
      )}
      {pending && (
        <ConfirmCard
          s={s}
          action={pending}
          onYes={confirmCall}
onNo={() => {
            declineAction(pending);
            setPending(null);
          }}
        />
      )}

      <BigButton s={s} title="💬  Porozmawiaj" secondary onPress={props.onOpenChat} />
      <BigButton s={s} title="🆘  Karta dla osoby, która pomoże" color={pc.no} onPress={() => showIceCard("patient")} />
    </ScrollView>
  );
}
