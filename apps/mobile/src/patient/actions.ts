import { Linking } from "react-native";
import { applyAction, createEvent, type Action } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, getAppState, setProfile } from "../store/appStore";
import { say } from "../tts";

/**
 * Wykonanie akcji, którą użytkownik POTWIERDZIŁ (albo która potwierdzenia nie wymaga).
 * Walidacja i zapis profilu: applyAction z core. Tu tylko efekty platformowe (telefon, TTS).
 */
export async function executeAction(action: Action): Promise<{ ok: boolean; message: string }> {
  const now = nowIso();
  const { profile } = getAppState();
  const res = applyAction(profile, action, { now, actor: "patient" });
  appendEvents(res.events);
  if (!res.ok) return { ok: false, message: "Tego nie mogę zrobić." };
  if (res.changed) setProfile(res.profile);

  switch (action.type) {
    case "call_contact": {
      const c = profile.contacts.find((x) => x.id === action.args.contactId);
      if (!c) return { ok: false, message: "Nie znam tego numeru." };
      const url = `tel:${c.phone.replace(/\s+/g, "")}`;
      const opened = await Linking.openURL(url).then(
        () => true,
        () => false,
      );
      if (!opened) {
        // TODO(A4): kolejka offline (queue_message) gdy brak sieci.
        appendEvents([createEvent("action_rejected", { action, reason: "call_unavailable", by: "patient" }, { now })]);
        return { ok: false, message: `Nie mogę teraz zadzwonić. Numer: ${c.phone}.` };
      }
      return { ok: true, message: `Dzwonię: ${c.name}.` };
    }
    case "speak":
      say(action.args.text);
      return { ok: true, message: action.args.text };
    default:
      return { ok: true, message: res.changed ? `Zapisane. ${res.summary}.` : res.summary };
  }
}

/** Użytkownik odpowiedział „NIE” na pytanie o potwierdzenie. */
export function declineAction(action: Action): void {
  appendEvents([createEvent("action_rejected", { action, reason: "declined_by_patient", by: "patient" }, { now: nowIso() })]);
}
