import * as Notifications from "expo-notifications";
import { minutesOfDay } from "@kotwica/core";

/**
 * Lokalne powiadomienia (bez push — działa z darmowym Apple ID i offline).
 * - alarm drabiny: „Czy pamięta Pan, dokąd Pan idzie?” → dotknięcie otwiera ekran alarmu,
 * - poranny check-in o preferences.morningCheckInTime (codziennie) + jedno ponowienie po 60 min.
 */

export const KIND_ALARM = "alarm";
export const KIND_CHECKIN = "checkin";
const ID_DAILY = "kotwica-checkin-daily";
const ID_RETRY = "kotwica-checkin-retry";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function requestNotificationPermission(): Promise<boolean> {
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const res = await Notifications.requestPermissionsAsync();
  return res.granted;
}

/** Natychmiastowe powiadomienie alarmu (np. z zadania w tle, gdy aplikacja nie jest na ekranie). */
export async function notifyAlarm(text: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: { title: "Kotwica", body: text, sound: true, data: { kind: KIND_ALARM } },
    trigger: null,
  });
}

/** Codzienne powiadomienie porannego check-inu (T5). */
export async function scheduleMorningCheckIn(hhmm: string, text: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(ID_DAILY).catch(() => undefined);
  const m = minutesOfDay(hhmm);
  await Notifications.scheduleNotificationAsync({
    identifier: ID_DAILY,
    content: { title: "Kotwica", body: text, sound: true, data: { kind: KIND_CHECKIN } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: Math.floor(m / 60), minute: m % 60 },
  });
}

/** Jedno ponowienie check-inu po `minutes` (gdy brak reakcji). */
export async function scheduleCheckInRetry(text: string, minutes = 60): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(ID_RETRY).catch(() => undefined);
  await Notifications.scheduleNotificationAsync({
    identifier: ID_RETRY,
    content: { title: "Kotwica", body: text, sound: true, data: { kind: KIND_CHECKIN } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: minutes * 60, repeats: false },
  });
}

export async function cancelCheckInRetry(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(ID_RETRY).catch(() => undefined);
}

/** Dotknięcie powiadomienia (także tego, które uruchomiło aplikację) → callback z rodzajem. */
export function onNotificationTap(cb: (kind: string) => void): () => void {
  void Notifications.getLastNotificationResponseAsync().then((r) => {
    const kind = r?.notification.request.content.data?.kind;
    if (typeof kind === "string") cb(kind);
  });
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const kind = r.notification.request.content.data?.kind;
    if (typeof kind === "string") cb(kind);
  });
  return () => sub.remove();
}
