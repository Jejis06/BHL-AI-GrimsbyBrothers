import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import * as Location from "expo-location";
import { formatDistancePl, getRouteHome, honorific, type LatLng, type Profile } from "@kotwica/core";
import { nowIso } from "../clock";
import { useMonitoring } from "../monitoring/locationStore";
import { pc, type PatientStyles } from "./style";
import { citationsText } from "./templates";

/** Kompas daje odczyt wiele razy na sekundę — odświeżamy strzałkę dopiero po zmianie o kilka stopni. */
const HEADING_STEP_DEG = 5;

/**
 * „Wróć do domu” (SPEC §4 get_route_home): strzałka kierunku, odległość, adres i opis domu.
 * Działa offline: GPS + kompas telefonu + profil. Odległość i azymut liczy core (geo).
 * Bez kompasu (np. symulator) strzałka pokazuje kierunek względem północy (góra ekranu).
 */
export function HomeCompass(props: { s: PatientStyles; profile: Profile }) {
  const { s, profile } = props;
  const m = useMonitoring();
  const simulated = m.source === "sim" && !!m.sim.route;
  const [own, setOwn] = useState<LatLng | null>(null);
  const [heading, setHeading] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const subs: Location.LocationSubscription[] = [];
    void (async () => {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      const granted = perm?.granted || (await Location.requestForegroundPermissionsAsync().catch(() => null))?.granted;
      if (!granted || !alive) return;
      const keep = (sub: Location.LocationSubscription) => (alive ? subs.push(sub) : sub.remove());
      if (!simulated) {
        await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 5 }, (loc) =>
          setOwn({ lat: loc.coords.latitude, lng: loc.coords.longitude }),
        )
          .then(keep)
          .catch(() => undefined);
      }
      await Location.watchHeadingAsync((h) => {
        const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
        if (deg < 0 || h.accuracy === 0) return;
        const rounded = Math.round(deg / HEADING_STEP_DEG) * HEADING_STEP_DEG;
        setHeading((prev) => (prev === rounded ? prev : rounded));
      })
        .then(keep)
        .catch(() => undefined);
    })();
    return () => {
      alive = false;
      subs.forEach((x) => x.remove());
    };
  }, [simulated]);

  const loc = simulated ? m.last : (own ?? m.last);
  const r = getRouteHome({ profile, context: { now: nowIso(), location: loc ? { lat: loc.lat, lng: loc.lng, ts: nowIso() } : null } });
  const d = r.data;
  const p = honorific(profile);

  if (!d.address) return null;

  const rotation = d.nav ? d.nav.bearingDeg - (heading ?? 0) : 0;

  return (
    <View style={[s.answer, { alignItems: "center", gap: 12 }]}>
      {d.inside ? (
        <Text style={[s.greeting, { textAlign: "center" }]}>🏠 Jest {p} w domu.</Text>
      ) : d.nav ? (
        <>
          <Arrow rotation={rotation} size={Math.round(180 * profile.preferences.fontScale)} />
          <Text style={[s.greeting, { textAlign: "center" }]}>{formatDistancePl(d.nav.distanceM)}</Text>
          <Text style={[s.answerText, { textAlign: "center" }]}>
            {heading !== null ? "Proszę iść tam, gdzie pokazuje strzałka." : `Kierunek: ${d.nav.direction}. Góra ekranu to północ.`}
          </Text>
        </>
      ) : (
        <Text style={[s.answerText, { textAlign: "center" }]}>Sprawdzam, gdzie jesteśmy…</Text>
      )}
      <View style={{ alignSelf: "stretch", gap: 6 }}>
        <Text style={[s.answerText, { fontWeight: "800" }]}>Dom: {d.address}</Text>
        {!!d.description && <Text style={s.answerText}>{d.description}</Text>}
        <Text style={s.source}>{citationsText(r.source, profile)}</Text>
      </View>
    </View>
  );
}

/** Strzałka z widoków (bez grafik i czcionek ze strzałkami — wygląda tak samo na iOS i Androidzie). */
function Arrow(props: { rotation: number; size: number }) {
  const { size } = props;
  const head = size * 0.32;
  return (
    <View
      accessible
      accessibilityLabel="Strzałka w stronę domu"
      style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 4, borderColor: pc.primary, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" }}
    >
      <View style={{ alignItems: "center", transform: [{ rotate: `${props.rotation}deg` }] }}>
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: head * 0.75,
            borderRightWidth: head * 0.75,
            borderBottomWidth: head,
            borderLeftColor: "transparent",
            borderRightColor: "transparent",
            borderBottomColor: pc.primary,
          }}
        />
        <View style={{ width: size * 0.14, height: size * 0.4, backgroundColor: pc.primary, borderBottomLeftRadius: 6, borderBottomRightRadius: 6 }} />
      </View>
    </View>
  );
}
