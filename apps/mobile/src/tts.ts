import * as Speech from "expo-speech";
import { getAppState } from "./store/appStore";

/** Czyta tekst po polsku (expo-speech). Wyłączane przełącznikiem w ustawieniach / na ekranie rozmowy. */
export function say(text: string, opts: { force?: boolean } = {}): void {
  if (!text.trim()) return;
  if (!opts.force && !getAppState().settings.ttsEnabled) return;
  void Speech.stop();
  Speech.speak(text, { language: "pl-PL", rate: 0.9 });
}

export function stopSpeaking(): void {
  void Speech.stop();
}
