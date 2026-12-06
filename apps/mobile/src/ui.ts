import { StyleSheet } from "react-native";

export const colors = {
  bg: "#FAF8F3",
  text: "#14281F",
  muted: "#5B6A62",
  primary: "#1F4D3A",
  ok: "#1F6B45",
  warn: "#9A5B12",
  err: "#A33A2B",
  border: "#DCE3DE",
  card: "#FFFFFF",
};

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  h1: { fontSize: 24, fontWeight: "700", color: colors.text },
  h2: { fontSize: 18, fontWeight: "600", color: colors.text },
  text: { fontSize: 16, color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 14, gap: 6, borderWidth: 1, borderColor: colors.border },
  button: { backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" },
  buttonSecondary: { backgroundColor: "#E2EFE7" },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  buttonTextSecondary: { color: colors.primary },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" },
  progressTrack: { height: 10, backgroundColor: "#E2EFE7", borderRadius: 5, overflow: "hidden" },
  progressFill: { height: 10, backgroundColor: colors.primary },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: "#FFFFFF", borderRadius: 12, padding: 12, fontSize: 16, minHeight: 60, textAlignVertical: "top" },
  mono: { fontFamily: "Menlo", fontSize: 12, color: colors.text },
});

export const mb = (bytes: number | null | undefined) => (bytes == null ? "?" : `${(bytes / 1024 / 1024).toFixed(0)} MB`);
