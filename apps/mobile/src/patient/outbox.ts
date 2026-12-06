import { useSyncExternalStore } from "react";
import { Linking, Platform } from "react-native";
import { createEvent, newId, type Profile } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, getAppState, readJson, writeJson } from "../store/appStore";

/**
 * Kolejka offline (SPEC §6 L3): telefon / SMS do bliskiej osoby, którego nie da się wykonać bez sieci.
 * Gdy sieć wróci, aplikacja pokazuje oczekujące wiadomości; wysłanie = systemowy ekran SMS albo telefon,
 * czyli użytkownik zatwierdza je jeszcze raz (aplikacja nigdy nie wysyła sama).
 */

export interface OutboxItem {
  id: string;
  contactId: string;
  /** "call" — prośba o telefon (call_contact bez sieci), "sms" — wiadomość z drabiny (queue_message). */
  kind: "call" | "sms";
  text: string;
  reason: string;
  createdAt: string;
  sentAt: string | null;
}

const FILE = "outbox.json";

let items: OutboxItem[] = [];
let ready = false;
const listeners = new Set<() => void>();

function set(next: OutboxItem[]): void {
  items = next;
  listeners.forEach((l) => l());
  writeJson(FILE, items);
}

export async function initOutbox(): Promise<void> {
  if (ready) return;
  ready = true;
  const raw = await readJson(FILE);
  if (Array.isArray(raw)) set(raw as OutboxItem[]);
}

export function pendingOutbox(): OutboxItem[] {
  return items.filter((i) => !i.sentAt);
}

export function useOutbox(): OutboxItem[] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
  );
}

/** Domyślna treść SMS-a — tylko fakty z profilu (imię, nazwisko). */
export function defaultMessage(profile: Profile): string {
  return `${profile.identity.firstName} ${profile.identity.lastName} prosi o kontakt (wiadomość z aplikacji Wracamy).`;
}

/** Dodaje wpis do kolejki (jeden oczekujący na kontakt i rodzaj — drabina może powtórzyć efekt). */
export function queueMessage(input: { contactId: string; kind: OutboxItem["kind"]; text?: string; reason: string }): OutboxItem {
  const dup = items.find((i) => !i.sentAt && i.contactId === input.contactId && i.kind === input.kind);
  if (dup) return dup;
  const now = nowIso();
  const item: OutboxItem = {
    id: newId("out"),
    contactId: input.contactId,
    kind: input.kind,
    text: input.text ?? defaultMessage(getAppState().profile),
    reason: input.reason,
    createdAt: now,
    sentAt: null,
  };
  set([...items, item]);
  appendEvents([
    createEvent(
      "action_proposed",
      { action: { type: "call_contact", args: { contactId: input.contactId } }, requiresConfirmation: true, queued: true, outboxId: item.id, kind: input.kind, reason: input.reason, channel: "mobile" },
      { now },
    ),
  ]);
  return item;
}

function smsUrl(phone: string, body: string): string {
  const sep = Platform.OS === "ios" ? "&" : "?";
  return `sms:${phone}${sep}body=${encodeURIComponent(body)}`;
}

/** Otwiera SMS albo telefon dla wpisu z kolejki. Zwraca false, gdy system nie otworzył aplikacji. */
export async function sendOutboxItem(item: OutboxItem, via: "sms" | "tel"): Promise<boolean> {
  const c = getAppState().profile.contacts.find((x) => x.id === item.contactId);
  if (!c) return false;
  const phone = c.phone.replace(/\s+/g, "");
  const opened = await Linking.openURL(via === "sms" ? smsUrl(phone, item.text) : `tel:${phone}`).then(
    () => true,
    () => false,
  );
  const now = nowIso();
  if (!opened) {
    appendEvents([createEvent("action_rejected", { action: { type: "call_contact", args: { contactId: c.id } }, outboxId: item.id, via, reason: "unavailable", by: "patient" }, { now })]);
    return false;
  }
  set(items.map((i) => (i.id === item.id ? { ...i, sentAt: now } : i)));
  appendEvents([createEvent("action_confirmed", { action: { type: "call_contact", args: { contactId: c.id } }, outboxId: item.id, via, by: "patient", channel: "mobile" }, { now })]);
  return true;
}
