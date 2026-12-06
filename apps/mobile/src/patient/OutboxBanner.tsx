import { Text, View } from "react-native";
import { useNetwork } from "../monitoring/network";
import { useAppState } from "../store/appStore";
import { say } from "../tts";
import { BigButton } from "./components";
import { sendOutboxItem, useOutbox, type OutboxItem } from "./outbox";
import { pc, type PatientStyles } from "./style";

/**
 * Oczekujące telefony / SMS-y z kolejki offline. Bez sieci: informacja, że czekają.
 * Gdy sieć wróci: przyciski „Wyślij SMS” / „Zadzwoń” (systemowy ekran = drugie potwierdzenie).
 */
export function OutboxBanner(props: { s: PatientStyles }) {
  const { s } = props;
  const { profile } = useAppState();
  const { online } = useNetwork();
  const pending = useOutbox().filter((i) => !i.sentAt);
  if (!pending.length) return null;

  const name = (i: OutboxItem) => profile.contacts.find((c) => c.id === i.contactId)?.name ?? i.contactId;

  async function send(i: OutboxItem, via: "sms" | "tel") {
    const ok = await sendOutboxItem(i, via);
    if (!ok) say(`Nie udało się otworzyć ${via === "sms" ? "wiadomości" : "telefonu"}. Proszę spróbować za chwilę.`);
  }

  if (!online) {
    return (
      <View style={[s.answer, { borderLeftColor: pc.muted }]}>
        <Text style={s.answerText}>
          Nie ma teraz sieci. Czeka {pending.length === 1 ? "wiadomość" : "kilka wiadomości"} do: {[...new Set(pending.map(name))].join(", ")}. Gdy sieć wróci, przypomnę.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      {pending.map((i) => (
        <View key={i.id} style={[s.answer, { borderLeftColor: pc.yes }]}>
          <Text style={s.answerText}>
            Sieć wróciła. {i.kind === "call" ? `Można już zadzwonić do: ${name(i)}.` : `Czeka wiadomość do: ${name(i)}.`}
          </Text>
          <View style={{ gap: 10 }}>
            <BigButton s={s} title="Wyślij SMS" icon="message" color={pc.yes} onPress={() => void send(i, "sms")} />
            <BigButton s={s} title="Zadzwoń" icon="phone" onPress={() => void send(i, "tel")} />
          </View>
        </View>
      ))}
    </View>
  );
}
