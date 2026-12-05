import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";
import { APP_NAME, getIdentity, toLocalIso } from "@kotwica/core";
import { demoProfile } from "./src/profile";

const identity = getIdentity({ profile: demoProfile, context: { now: toLocalIso(new Date()) } });

export default function App() {
  return (
    <View style={styles.container}>
      <Text style={styles.brand}>{APP_NAME}</Text>
      <Text style={styles.greeting}>Dzień dobry, {identity.data.preferredAddress}.</Text>
      <Text style={styles.name}>
        {identity.data.firstName} {identity.data.lastName}
      </Text>
      <Text style={styles.source}>źródło: {identity.source.join(", ")}</Text>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", padding: 24 },
  brand: { fontSize: 20, color: "#555", marginBottom: 24 },
  greeting: { fontSize: 32, fontWeight: "600", textAlign: "center" },
  name: { fontSize: 40, fontWeight: "700", marginTop: 12, textAlign: "center" },
  source: { fontSize: 14, color: "#888", marginTop: 24 },
});
