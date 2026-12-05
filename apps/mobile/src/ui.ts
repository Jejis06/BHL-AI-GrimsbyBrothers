import { StyleSheet } from "react-native";

export const colors = {
  bg: "#ffffff",
  text: "#111111",
  muted: "#666666",
  primary: "#1f5fbf",
  ok: "#1d7a3a",
  warn: "#a15c00",
  err: "#b00020",
  border: "#dddddd",
  card: "#f5f6f8",
};

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  h1: { fontSize: 24, fontWeight: "700", color: colors.text },
  h2: { fontSize: 18, fontWeight: "600", color: colors.text },
  text: { fontSize: 16, color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 6 },
  button: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" },
  buttonSecondary: { backgroundColor: "#e4e8ef" },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  buttonTextSecondary: { color: colors.text },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" },
  progressTrack: { height: 10, backgroundColor: "#e4e8ef", borderRadius: 5, overflow: "hidden" },
  progressFill: { height: 10, backgroundColor: colors.primary },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, fontSize: 16, minHeight: 60, textAlignVertical: "top" },
  mono: { fontFamily: "Menlo", fontSize: 12, color: colors.text },
});

export const mb = (bytes: number | null | undefined) => (bytes == null ? "?" : `${(bytes / 1024 / 1024).toFixed(0)} MB`);
