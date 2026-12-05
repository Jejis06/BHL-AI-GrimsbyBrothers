import * as Speech from "expo-speech";
import { getAppState } from "./store/appStore";

/** Czyta tekst po polsku (expo-speech). Wyłączane przełącznikiem w ustawieniach / na ekranie rozmowy. */
export function say(text: string, opts: { force?: boolean; loud?: boolean } = {}): void {
  if (!text.trim()) return;
  if (!opts.force && !getAppState().settings.ttsEnabled) return;
  void Speech.stop();
  Speech.speak(text, { language: "pl-PL", rate: opts.loud ? 0.85 : 0.9, ...(opts.loud ? { volume: 1 } : {}) });
}

export function stopSpeaking(): void {
  void Speech.stop();
}
