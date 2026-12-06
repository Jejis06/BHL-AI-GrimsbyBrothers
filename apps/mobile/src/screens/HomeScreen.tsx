import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { createEvent, getCurrentContext, honorific, localDate, localTime, type Action, type Profile, type Task } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, useAppState } from "../store/appStore";
import { say, stopSpeaking } from "../tts";
import { useNetwork } from "../monitoring/network";
import { BigButton, ConfirmCard } from "../patient/components";
import { patientStyles, pc } from "../patient/style";
import { Icon, type IconName } from "../patient/icons";
import { HomeCompass } from "../patient/HomeCompass";
import { openCrisis, openNavigator } from "../crisis/crisisStore";
import { OutboxBanner } from "../patient/OutboxBanner";
import { showIceCard } from "../patient/iceStore";
import { citationsText, currentContext, routeHome, whereAmIGoing, whoAmI, type TileAnswer } from "../patient/templates";
import { declineAction, executeAction } from "../patient/actions";

type Tile = "who" | "where" | "home" | "call";

const TILES: { id: Tile; icon: IconName; label: string; bg: string; fg: string }[] = [
  { id: "who", icon: "user", label: "Kim jestem", bg: pc.rose, fg: pc.roseText },
  { id: "where", icon: "navigation", label: "Dokąd idę", bg: pc.blue, fg: "#24527F" },
  { id: "home", icon: "home", label: "Wróć do domu", bg: pc.mint, fg: pc.mintText },
  { id: "call", icon: "phone", label: "Zadzwoń", bg: pc.rose, fg: pc.roseText },
];

/** Najbliższe zadanie: trwające („TERAZ”) albo następne zaplanowane („NASTĘPNIE”). Tylko z profilu. */
function nowCard(profile: Profile): { label: string; task: Pick<Task, "title" | "dueAt">; when: string } | null {
  const ctx = currentContext();
  const active = getCurrentContext({ profile, context: ctx }).data.activeTask;
  if (active) return { label: "TERAZ", task: active, when: localTime(active.dueAt) };
  const next = profile.tasks
    .filter((t) => t.status === "planned" && t.dueAt >= ctx.now)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
  if (!next) return null;
  const today = localDate(next.dueAt) === localDate(ctx.now);
  return { label: today ? "DZIŚ" : "WKRÓTCE", task: next, when: today ? localTime(next.dueAt) : `${localDate(next.dueAt).slice(8, 10)}.${localDate(next.dueAt).slice(5, 7)}, ${localTime(next.dueAt)}` };
}

/** Ekran główny pacjenta: lista 4 pytań działających bez LLM (szablony + narzędzia core). */
export function HomeScreen(props: { onOpenChat: () => void }) {
  const { profile } = useAppState();
  const net = useNetwork();
  const s = patientStyles(profile.preferences.fontScale);
  const [tile, setTile] = useState<Tile | null>(null);
  const [answer, setAnswer] = useState<TileAnswer | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const scrollDown = () => setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  const card = nowCard(profile);
  const home = profile.places.find((p) => p.kind === "home");
  const addr = profile.identity.preferredAddress;
  const withYou = `Jestem z ${honorific(profile) === "Pan" ? "Panem" : "Panią"}.`;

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

  function readAloud() {
    stopSpeaking();
    say(`Dzień dobry, ${addr}. ${withYou}${card ? ` ${card.label === "TERAZ" ? "Teraz" : "Dziś"}: ${card.task.title}, o ${localTime(card.task.dueAt)}.` : ""}`);
  }

  function goHome() {
    if (!home) return open("home");
    appendEvents([createEvent("crisis_option_chosen", { optionId: `nav:${home.id}`, kind: "navigate", manual: true, origin: "home", channel: "mobile" }, { now: nowIso() })]);
    openNavigator(home.id);
  }

  return (
    <View style={s.screen}>
      <ScrollView ref={scroll} style={s.screen} contentContainerStyle={s.content}>
        {/* nagłówek: logo + czytanie na głos */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: pc.primary, alignItems: "center", justifyContent: "center" }}>
            <Icon name="home" color="#fff" size={24} />
          </View>
          <Text style={{ flex: 1, fontSize: 26, fontWeight: "800", color: pc.text }}>Wracamy</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Przeczytaj na głos" onPress={readAloud} style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: pc.mint, alignItems: "center", justifyContent: "center" }}>
            <Icon name="speaker" color={pc.primary} size={26} />
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: -4 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: pc.primary }} />
          <Text style={s.sub}>{net.online ? "Działa też bez internetu" : "Działa bez internetu"}</Text>
        </View>

        <View style={{ gap: 6, marginTop: 6 }}>
          <Text style={s.hero}>
            Dzień dobry,{"\n"}
            {addr}.
          </Text>
          <Text style={[s.sub, { fontSize: s.sub.fontSize + 4 }]}>{withYou}</Text>
        </View>

        {card && (
          <View style={{ backgroundColor: pc.mint, borderRadius: 16, borderLeftWidth: 5, borderLeftColor: pc.primary, padding: 18, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name="clock" size={18} color={pc.muted} />
              <Text style={{ fontSize: 14, fontWeight: "700", letterSpacing: 2, color: pc.muted }}>{card.label}</Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 12 }}>
              <Text style={{ flex: 1, fontSize: s.answerText.fontSize + 2, fontWeight: "800", color: pc.text }}>{card.task.title}</Text>
              <Text style={{ fontSize: s.answerText.fontSize + 2, fontWeight: "600", color: pc.text }}>{card.when}</Text>
            </View>
          </View>
        )}

        <OutboxBanner s={s} />

        <View style={{ gap: 12 }}>
          {TILES.map((t) => (
            <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={t.label} onPress={() => open(t.id)} style={[s.listRow, tile === t.id && s.listRowActive]}>
              <View style={[s.listIcon, { backgroundColor: t.bg }]}>
                <Icon name={t.icon} color={t.fg} size={28} />
              </View>
              <Text style={s.listText}>{t.label}</Text>
              <Icon name="chevron" color={pc.muted} size={24} />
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

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pomóż mi"
          onPress={() => openCrisis("home")}
          style={{ backgroundColor: pc.sand, borderRadius: 18, paddingVertical: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14 }}
        >
          <Icon name="heart" color={pc.sandText} size={32} />
          <Text style={{ fontSize: s.hero.fontSize - 6, fontWeight: "800", color: pc.sandText }}>Pomóż mi</Text>
        </Pressable>

        <Pressable accessibilityRole="button" onPress={props.onOpenChat} style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 10 }}>
          <Icon name="chat" color={pc.primary} size={20} />
          <Text style={{ fontSize: s.sub.fontSize + 2, fontWeight: "700", color: pc.primary }}>Porozmawiaj z asystentem</Text>
        </Pressable>
      </ScrollView>

      {/* stały dolny pasek: droga do domu i karta dla pomocnika — zawsze pod kciukiem */}
      <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderTopWidth: 1, borderTopColor: pc.line, backgroundColor: pc.bg }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Wróć do domu"
          onPress={goHome}
          style={{ flex: 1, backgroundColor: pc.mint, borderRadius: 16, borderWidth: 1.5, borderColor: "#C9DDD0", paddingVertical: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 }}
        >
          <Icon name="home" color={pc.primary} size={26} />
          <Text style={{ fontSize: s.bigButtonText.fontSize + 3, fontWeight: "800", color: pc.primary }}>Wróć do domu</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Karta ICE"
          onPress={() => showIceCard("patient")}
          style={{ width: 96, backgroundColor: pc.surface, borderRadius: 16, borderWidth: 1.5, borderColor: pc.border, alignItems: "center", justifyContent: "center", gap: 4 }}
        >
          <Icon name="shield" color={pc.primary} size={26} />
          <Text style={{ fontSize: 15, fontWeight: "700", color: pc.primary, textAlign: "center" }}>Karta{"\n"}ICE</Text>
        </Pressable>
      </View>
    </View>
  );
}
