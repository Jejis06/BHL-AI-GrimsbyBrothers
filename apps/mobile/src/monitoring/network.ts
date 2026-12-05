import { useSyncExternalStore } from "react";
import * as Network from "expo-network";

/**
 * Stan sieci telefonu (expo-network). „Online” = jest jakiekolwiek połączenie (Wi-Fi albo komórkowe);
 * tryb samolotowy / blackout = offline. DEV: ręczne wymuszenie stanu (ekran testu decyzji).
 * Bez zależności od drabiny — reakcję podpina App (onNetworkChange), żeby uniknąć cykli importów.
 */

export interface NetworkSnapshot {
  online: boolean;
  /** Stan z urządzenia (null = jeszcze nieznany). */
  device: boolean | null;
  /** DEV: wymuszony stan; null = jak urządzenie. */
  override: boolean | null;
}

let snap: NetworkSnapshot = { online: true, device: null, override: null };
const listeners = new Set<() => void>();
const changeCallbacks = new Set<(online: boolean) => void>();

function update(patch: Partial<Omit<NetworkSnapshot, "online">>): void {
  const next = { ...snap, ...patch };
  const online = next.override ?? next.device ?? true;
  const changed = online !== snap.online;
  snap = { ...next, online };
  listeners.forEach((l) => l());
  if (changed) changeCallbacks.forEach((cb) => cb(online));
}

const fromState = (s: Network.NetworkState) => s.isConnected !== false;

let started = false;

export async function initNetwork(): Promise<void> {
  if (started) return;
  started = true;
  Network.addNetworkStateListener((e) => update({ device: fromState(e) }));
  const s = await Network.getNetworkStateAsync().catch(() => null);
  if (s) update({ device: fromState(s) });
}

export function isOnline(): boolean {
  return snap.online;
}

/** Wywoływane przy każdej zmianie online ↔ offline. */
export function onNetworkChange(cb: (online: boolean) => void): () => void {
  changeCallbacks.add(cb);
  return () => changeCallbacks.delete(cb);
}

/** DEV: symulacja blackoutu bez trybu samolotowego (symulator nie ma przełącznika sieci). */
export function setNetworkOverride(online: boolean | null): void {
  update({ override: online });
}

export function useNetwork(): NetworkSnapshot {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snap,
  );
}
