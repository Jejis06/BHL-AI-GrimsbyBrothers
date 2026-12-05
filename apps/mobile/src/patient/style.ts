import { StyleSheet } from "react-native";

/** Paleta pacjenta: wysoki kontrast, duże elementy (SPEC §1 p. 4, A2). */
export const pc = {
  bg: "#ffffff",
  text: "#000000",
  muted: "#3d3d3d",
  primary: "#0b4fa8",
  primaryText: "#ffffff",
  yes: "#0f6b2f",
  no: "#8a1c1c",
  card: "#eef2f8",
  border: "#0b4fa8",
};

/** Style przeskalowane przez preferences.fontScale z profilu. */
export function patientStyles(fontScale: number) {
  const f = (n: number) => Math.round(n * fontScale);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: pc.bg },
    content: { padding: 16, gap: f(14) },
    greeting: { fontSize: f(26), fontWeight: "800", color: pc.text },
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
    answer: { backgroundColor: pc.card, borderRadius: 16, padding: 16, gap: 8, borderLeftWidth: 6, borderLeftColor: pc.border },
    answerText: { fontSize: f(20), lineHeight: f(28), color: pc.text },
    source: { fontSize: f(14), color: pc.muted },
    bigButton: { backgroundColor: pc.primary, borderRadius: 14, paddingVertical: f(16), paddingHorizontal: 16, alignItems: "center" },
    bigButtonSecondary: { backgroundColor: "#dfe5ee" },
    bigButtonText: { fontSize: f(19), fontWeight: "800", color: pc.primaryText },
    bigButtonTextSecondary: { color: pc.text },
    row: { flexDirection: "row", gap: 12 },
    input: { borderWidth: 2, borderColor: pc.border, borderRadius: 14, padding: 14, fontSize: f(19), minHeight: f(56), color: pc.text },
    bubbleUser: { alignSelf: "flex-end", backgroundColor: "#dfe5ee", borderRadius: 16, padding: 12, maxWidth: "88%" },
    bubbleAgent: { alignSelf: "flex-start", backgroundColor: pc.card, borderRadius: 16, padding: 12, maxWidth: "92%", gap: 6 },
    bubbleText: { fontSize: f(19), lineHeight: f(26), color: pc.text },
  });
}

export type PatientStyles = ReturnType<typeof patientStyles>;
