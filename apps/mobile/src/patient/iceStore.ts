import { useSyncExternalStore } from "react";
import { createEvent } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents } from "../store/appStore";

/** Czy pełnoekranowa karta ICE jest otwarta (z ekranu Start, z rozmowy albo z drabiny L4). */
let open = false;
const listeners = new Set<() => void>();
const set = (v: boolean) => {
  open = v;
  listeners.forEach((l) => l());
};

export function showIceCard(reason: "patient" | "agent" | "escalation"): void {
  if (open) return;
  set(true);
  appendEvents([createEvent("prompt_shown", { text: "karta ICE", ice: true, reason, channel: "mobile" }, { now: nowIso() })]);
}

export function hideIceCard(): void {
  set(false);
}

export function useIceCardOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => open,
  );
}
