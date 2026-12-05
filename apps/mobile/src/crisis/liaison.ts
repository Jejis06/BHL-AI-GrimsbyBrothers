import * as Location from "expo-location";
import { createEvent, draftSms, nearestStreetName, rankContacts, type Intent, type SmsDraft } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, getAppState } from "../store/appStore";
import { getLastLocation } from "../monitoring/locationStore";
import { isOnline } from "../monitoring/network";
import { queueMessage, sendOutboxItem } from "../patient/outbox";
import { getStreetGraph } from "./streetGraph";

/**
 * Łącznik (core: liaison): kogo powiadomić i jaki SMS — z faktów (profil, położenie, słowa pacjenta).
 * Z zasięgiem: otwiera gotowy SMS (iOS wymaga dotknięcia „Wyślij”). Bez zasięgu: kolejka, wyjdzie po powrocie sieci.
 * Położenie w treści tylko, gdy kontakt ma shareLocation: true (pilnuje draftSms).
 */
export async function sendLiaisonSms(input: { contactId?: string; intent?: Intent; words?: string }): Promise<{ draft: SmsDraft; sent: boolean; queued: boolean }> {
  const { profile } = getAppState();
  const now = nowIso();
  const here = getLastLocation() ?? (await lastKnown());
  const contact = (input.contactId && profile.contacts.find((c) => c.id === input.contactId)) || rankContacts(profile, now, here)[0]?.contact;
  if (!contact) throw new Error("brak kontaktów w profilu");
  const graph = here ? getStreetGraph() : null;
  const street = graph && here ? nearestStreetName(graph, here) : undefined;
  const draft = draftSms({
    profile,
    contact,
    now,
    location: here,
    ...(street ? { nearestStreet: street } : {}),
    ...(input.intent ? { intent: input.intent } : {}),
    ...(input.words ? { patientWords: input.words } : {}),
  });
  const online = isOnline();
  appendEvents([createEvent("contact_drafted", { contactId: contact.id, includesLocation: draft.includesLocation, channel: online ? "sms" : "queue" }, { now })]);
  const item = queueMessage({ contactId: contact.id, kind: "sms", text: draft.body, reason: "Łącznik: tryb kryzysowy" });
  if (!online) return { draft, sent: false, queued: true };
  // kolejka trzyma jeden oczekujący SMS na kontakt — wysyłamy zawsze świeżą treść
  const sent = await sendOutboxItem({ ...item, text: draft.body }, "sms");
  return { draft, sent, queued: !sent };
}

/** Gdy monitoring nie ma jeszcze próbki — ostatnia pozycja z systemu (bez czekania na nowy fix). */
async function lastKnown(): Promise<{ lat: number; lng: number; ts: string } | null> {
  const p = await Location.getLastKnownPositionAsync().catch(() => null);
  return p ? { lat: p.coords.latitude, lng: p.coords.longitude, ts: nowIso() } : null;
}
