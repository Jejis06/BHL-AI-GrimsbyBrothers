import { Platform, StyleSheet } from "react-native";

/**
 * Paleta pacjenta „Kotwica”: spokojna (krem, ciemna zieleń, mięta, piasek), wysoki kontrast tekstu
 * (ciemna zieleń na kremie ≈ 12:1), duże elementy (SPEC §1 p. 4, A2).
 */
export const pc = {
  bg: "#FAF8F3",
  surface: "#FFFFFF",
  text: "#14281F",
  muted: "#4F5F57",
  primary: "#1F4D3A",
  primaryText: "#FFFFFF",
  mint: "#E2EFE7",
  mintText: "#1F4D3A",
  sand: "#F8E7CC",
  sandText: "#5A3A12",
  blue: "#E3EDF7",
  rose: "#F8E1E1",
  roseText: "#8A2F2F",
  yes: "#1F6B45",
  no: "#A33A2B",
  card: "#EEF4F0",
  border: "#DCE3DE",
  line: "#E6E9E4",
};

/** Szeryfowy krój do powitań (systemowy, bez pobierania fontów). */
export const serif = Platform.select({ ios: "Georgia", android: "serif", default: undefined });

/** Style przeskalowane przez preferences.fontScale z profilu. */
export function patientStyles(fontScale: number) {
  const f = (n: number) => Math.round(n * fontScale);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: pc.bg },
    content: { padding: 20, gap: f(14), paddingBottom: 32 },
    greeting: { fontSize: f(26), fontWeight: "800", color: pc.text },
    hero: { fontFamily: serif, fontSize: f(34), lineHeight: f(41), color: pc.text },
    sub: { fontSize: f(16), color: pc.muted },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    tile: {
      flexBasis: "47%",
      flexGrow: 1,
      minHeight: f(110),
      backgroundColor: pc.primary,
      borderRadius: 18,
      padding: 14,
      justifyContent: "center",
      alignItems: "center",
    },
    tileIcon: { fontSize: f(30), color: pc.primaryText },
    tileText: { fontSize: f(20), fontWeight: "800", color: pc.primaryText, textAlign: "center" },
    /** Wiersz-lista: ikona w kółku, etykieta, strzałka (ekran Start). */
    listRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 16,
      backgroundColor: pc.surface,
      borderWidth: 1.5,
      borderColor: pc.border,
      borderRadius: 18,
      paddingVertical: f(14),
      paddingHorizontal: 16,
    },
    listRowActive: { borderColor: pc.primary, borderWidth: 2.5 },
    listIcon: { width: f(54), height: f(54), borderRadius: f(27), alignItems: "center", justifyContent: "center" },
    listText: { flex: 1, fontSize: f(24), fontWeight: "700", color: pc.text },
    answer: { backgroundColor: pc.card, borderRadius: 18, padding: 18, gap: 8, borderLeftWidth: 5, borderLeftColor: pc.primary },
    answerText: { fontSize: f(20), lineHeight: f(28), color: pc.text },
    source: { fontSize: f(14), color: pc.muted },
    bigButton: { backgroundColor: pc.primary, borderRadius: 18, paddingVertical: f(16), paddingHorizontal: 16, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10 },
    bigButtonSecondary: { backgroundColor: pc.surface, borderWidth: 1.5, borderColor: pc.border },
    bigButtonText: { fontSize: f(19), fontWeight: "800", color: pc.primaryText, textAlign: "center" },
    bigButtonTextSecondary: { color: pc.text },
    row: { flexDirection: "row", gap: 12 },
    input: { borderWidth: 1.5, borderColor: pc.border, backgroundColor: pc.surface, borderRadius: 16, padding: 14, fontSize: f(19), minHeight: f(56), color: pc.text },
    bubbleUser: { alignSelf: "flex-end", backgroundColor: pc.mint, borderRadius: 18, borderBottomRightRadius: 6, padding: 12, maxWidth: "88%" },
    bubbleAgent: { alignSelf: "flex-start", backgroundColor: pc.surface, borderWidth: 1, borderColor: pc.border, borderRadius: 18, borderBottomLeftRadius: 6, padding: 12, maxWidth: "92%", gap: 6 },
    bubbleText: { fontSize: f(19), lineHeight: f(26), color: pc.text },
  });
}

export type PatientStyles = ReturnType<typeof patientStyles>;
