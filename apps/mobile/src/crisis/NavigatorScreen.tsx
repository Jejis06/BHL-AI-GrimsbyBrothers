import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import * as Location from "expo-location";
import Svg, { Circle, G, Line, Path, Polygon, Polyline } from "react-native-svg";
import { bearingDeg, createEvent, formatDistancePl, haversineM, honorific, navigablePlaces, routeProgress, routeTo, type LatLng, type Route, type StreetGraph } from "@kotwica/core";
import { nowIso } from "../clock";
import { appendEvents, useAppState } from "../store/appStore";
import { useMonitoring } from "../monitoring/locationStore";
import { patientStyles, pc } from "../patient/style";
import { Icon } from "../patient/icons";
import { say, stopSpeaking } from "../tts";
import { backToCrisis, closeCrisis, useCrisis } from "./crisisStore";
import { getStreetGraph } from "./streetGraph";

const ROUTE_COLOR = "#1F4D3A";
const HEADING_STEP_DEG = 5;

/**
 * Nawigator (core: navigator). Trasa po grafie ulic OSM (offline), tylko do domu i zatwierdzonych miejsc.
 * Mapa w SVG (rzut równoodległościowy z cos(lat)), duże polecenie, strzałka względem kompasu, TTS przy zmianie kroku.
 */
export function NavigatorScreen() {
  const { profile } = useAppState();
  const crisis = useCrisis();
  const m = useMonitoring();
  const s = patientStyles(profile.preferences.fontScale);
  const { width } = useWindowDimensions();
  const simulated = m.source === "sim" && !!m.sim.route;
  const [own, setOwn] = useState<LatLng | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [computeMs, setComputeMs] = useState<number | null>(null);
  const graph = useMemo<StreetGraph | null>(() => {
    try {
      return getStreetGraph();
    } catch {
      return null;
    }
  }, []);

  const place = navigablePlaces(profile).find((p) => p.id === crisis.placeId) ?? null;
  const here: LatLng | null = simulated ? (m.last ? { lat: m.last.lat, lng: m.last.lng } : null) : (own ?? (m.last ? { lat: m.last.lat, lng: m.last.lng } : null));

  // GPS + kompas (jak HomeCompass)
  useEffect(() => {
    let alive = true;
    const subs: Location.LocationSubscription[] = [];
    void (async () => {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      const granted = perm?.granted || (await Location.requestForegroundPermissionsAsync().catch(() => null))?.granted;
      if (!granted || !alive) return;
      const keep = (sub: Location.LocationSubscription) => (alive ? subs.push(sub) : sub.remove());
      if (!simulated) {
        await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 5 }, (loc) => setOwn({ lat: loc.coords.latitude, lng: loc.coords.longitude }))
          .then(keep)
          .catch(() => undefined);
      }
      await Location.watchHeadingAsync((h) => {
        const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
        if (deg < 0 || h.accuracy === 0) return;
        const r = Math.round(deg / HEADING_STEP_DEG) * HEADING_STEP_DEG;
        setHeading((prev) => (prev === r ? prev : r));
      })
        .then(keep)
        .catch(() => undefined);
    })();
    return () => {
      alive = false;
      subs.forEach((x) => x.remove());
    };
  }, [simulated]);

  function compute(from: LatLng, reason: "start" | "offroute") {
    if (!place) return;
    const t0 = Date.now();
    const r = routeTo(graph, from, { lat: place.lat, lng: place.lng }, place.name);
    const ms = Date.now() - t0;
    setRoute(r);
    setComputeMs(ms);
    appendEvents([
      createEvent(
        "route_started",
        { placeId: place.id, distanceM: Math.round(r.distanceM), mode: r.mode, computeMs: ms, recompute: reason === "offroute", channel: "mobile" },
        { now: nowIso() },
      ),
    ]);
  }

  // pierwsza trasa, gdy znamy pozycję
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !here || !place) return;
    started.current = true;
    compute(here, "start");
  }, [here?.lat, here?.lng, place?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const progress = route && here ? routeProgress(route, here) : null;

  // zejście z trasy → nowa trasa (nie częściej niż co 10 s)
  const lastRecompute = useRef(0);
  useEffect(() => {
    if (!progress?.offRoute || !here || progress.arrived) return;
    if (Date.now() - lastRecompute.current < 10_000) return;
    lastRecompute.current = Date.now();
    say("Zmieniam trasę.");
    compute(here, "offroute");
  }, [progress?.offRoute, here?.lat, here?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // TTS przy zmianie kroku; dotarcie
  const spokenStep = useRef<string>("");
  const arrivedLogged = useRef(false);
  useEffect(() => {
    if (!progress || !place) return;
    if (progress.arrived) {
      if (arrivedLogged.current) return;
      arrivedLogged.current = true;
      appendEvents([createEvent("route_arrived", { placeId: place.id, channel: "mobile" }, { now: nowIso() })]);
      say(`Jest ${honorific(profile)} na miejscu: ${place.name}. ${place.description}`, { loud: true });
      return;
    }
    const key = `${route?.distanceM}:${progress.stepIndex}`;
    if (spokenStep.current === key) return;
    spokenStep.current = key;
    say(progress.step.instruction);
  }, [progress?.stepIndex, progress?.arrived, route]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => stopSpeaking(), []);

  if (!place) {
    return (
      <View style={[s.screen, s.content]}>
        <Text style={s.greeting}>Nie znam tego miejsca.</Text>
        <BackButtons s={s} />
      </View>
    );
  }

  const arrow = progress && route && here ? lookAheadBearing(route, here, progress.bearingDeg) - (heading ?? 0) : 0;
  const mapW = width - 32;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <View style={[s.row, { justifyContent: "space-between", alignItems: "center" }]}>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="pin" size={20} color={pc.primary} />
          <Text style={[s.sub, { flex: 1, fontWeight: "700", color: pc.text }]}>Idziemy: {place.name}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Zamknij" onPress={() => (stopSpeaking(), closeCrisis())} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, backgroundColor: pc.mint }}>
          <Icon name="close" size={18} color={pc.primary} />
          <Text style={[s.sub, { color: pc.primary, fontWeight: "700" }]}>Zamknij</Text>
        </Pressable>
      </View>

      {!here && <Text style={s.greeting}>Szukam, gdzie jesteśmy…</Text>}

      {progress?.arrived ? (
        <View style={[s.answer, { backgroundColor: pc.mint }]}>
          <Text style={s.hero}>
            Jest {honorific(profile)} na miejscu: {place.name}.
          </Text>
          {!!place.description && <Text style={s.answerText}>{place.description}</Text>}
        </View>
      ) : (
        progress && (
          <View style={[s.row, { alignItems: "center", gap: 16, backgroundColor: pc.surface, borderRadius: 18, borderWidth: 1.5, borderColor: pc.border, padding: 14 }]}>
            <ArrowSvg rotation={arrow} size={96} />
            <View style={{ flex: 1 }}>
              <Text style={[s.greeting, { fontSize: s.greeting.fontSize * 0.95 }]}>{progress.step.instruction}</Text>
              <Text style={s.sub}>
                Zostało {formatDistancePl(progress.remainingM)} · ok. {Math.max(1, Math.round(progress.remainingM / 50))} min
              </Text>
            </View>
          </View>
        )
      )}

      {route && here && <RouteMap graph={graph} route={route} here={here} target={{ lat: place.lat, lng: place.lng }} width={mapW} height={Math.round(mapW * 0.9)} />}

      <Text style={s.source}>
        {route ? `Trasa: ${route.mode === "graph" ? "po ulicach (mapa w telefonie)" : "linia prosta"} · ${Math.round(route.distanceM)} m · liczenie ${computeMs ?? "?"} ms` : ""}
        {heading === null ? " · bez kompasu (góra = północ)" : ""}
      </Text>
      <Text style={s.source}>Adres: {place.address}</Text>

      <BackButtons s={s} />
    </ScrollView>
  );
}

function BackButtons({ s }: { s: ReturnType<typeof patientStyles> }) {
  return (
    <View style={[s.row, { marginTop: 8 }]}>
      <Pressable accessibilityRole="button" onPress={() => (stopSpeaking(), backToCrisis())} style={[s.bigButton, s.bigButtonSecondary, { flex: 1 }]}>
        <Icon name="back" size={24} color={pc.text} />
        <Text style={[s.bigButtonText, s.bigButtonTextSecondary]}>Inna pomoc</Text>
      </Pressable>
    </View>
  );
}

/**
 * Kierunek strzałki: do pierwszego punktu trasy co najmniej LOOK_AHEAD_M przed pacjentem.
 * routeProgress (core) celuje w następny węzeł, który bywa kilka metrów obok — wtedy strzałka „kręci się”
 * (np. pokazuje wschód, choć trasa idzie na północ). TODO(B): przenieść do routeProgress.
 */
const LOOK_AHEAD_M = 25;
function lookAheadBearing(route: Route, here: LatLng, fallback: number): number {
  const pts = route.points;
  let best = 0;
  let bestD = Infinity;
  pts.forEach((p, i) => {
    const d = haversineM(here, p);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  for (let i = best; i < pts.length; i++) {
    if (haversineM(here, pts[i]!) >= LOOK_AHEAD_M) return bearingDeg(here, pts[i]!);
  }
  return fallback;
}

function ArrowSvg({ rotation, size }: { rotation: number; size: number }) {
  const c = size / 2;
  return (
    <View accessible accessibilityLabel="Strzałka kierunku" style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={c} cy={c} r={c - 3} fill="#fff" stroke={pc.primary} strokeWidth={4} />
        <G rotation={rotation} origin={`${c}, ${c}`}>
          <Polygon points={`${c},${size * 0.14} ${size * 0.74},${size * 0.56} ${c},${size * 0.46} ${size * 0.26},${size * 0.56}`} fill={pc.primary} />
          <Line x1={c} y1={size * 0.46} x2={c} y2={size * 0.82} stroke={pc.primary} strokeWidth={size * 0.12} strokeLinecap="round" />
        </G>
      </Svg>
    </View>
  );
}

/** Mapa: cienkie ulice w okolicy trasy, gruba trasa, kropka pacjenta, pinezka celu. */
function RouteMap(props: { graph: StreetGraph | null; route: Route; here: LatLng; target: LatLng; width: number; height: number }) {
  const { graph, route, here, target, width, height } = props;
  const view = useMemo(() => {
    const pts = [...route.points, here, target];
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const p of pts) {
      minLat = Math.min(minLat, p.lat);
      maxLat = Math.max(maxLat, p.lat);
      minLng = Math.min(minLng, p.lng);
      maxLng = Math.max(maxLng, p.lng);
    }
    const padLat = Math.max((maxLat - minLat) * 0.15, 0.0006);
    const padLng = Math.max((maxLng - minLng) * 0.15, 0.0009);
    minLat -= padLat; maxLat += padLat; minLng -= padLng; maxLng += padLng;
    const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const wDeg = (maxLng - minLng) * k;
    const hDeg = maxLat - minLat;
    const scale = Math.min(width / wDeg, height / hDeg);
    const ox = (width - wDeg * scale) / 2;
    const oy = (height - hDeg * scale) / 2;
    const proj = (lat: number, lng: number) => [ox + (lng - minLng) * k * scale, oy + (maxLat - lat) * scale] as const;
    // ulice w ramce (każda krawędź raz)
    const streets: string[] = [];
    if (graph) {
      for (let i = 0; i < graph.lat.length; i++) {
        const la = graph.lat[i]!, ln = graph.lng[i]!;
        if (la < minLat || la > maxLat || ln < minLng || ln > maxLng) continue;
        const [x1, y1] = proj(la, ln);
        for (const e of graph.adj[i] ?? []) {
          const j = e[0];
          if (j < i) continue;
          const [x2, y2] = proj(graph.lat[j]!, graph.lng[j]!);
          streets.push(`M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`);
        }
      }
    }
    return { proj, streets: streets.join("") };
  }, [graph, route, target.lat, target.lng, width, height]); // eslint-disable-line react-hooks/exhaustive-deps

  const routePts = route.points.map((p) => view.proj(p.lat, p.lng).map((v) => v.toFixed(1)).join(",")).join(" ");
  const [hx, hy] = view.proj(here.lat, here.lng);
  const [tx, ty] = view.proj(target.lat, target.lng);
  return (
    <View style={{ width, height, backgroundColor: "#EFEBE0", borderRadius: 18, overflow: "hidden", borderWidth: 1.5, borderColor: pc.border }}>
      <Svg width={width} height={height}>
        {!!view.streets && <PathD d={view.streets} />}
        <Polyline points={routePts} fill="none" stroke={ROUTE_COLOR} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
        <G>
          <Line x1={tx} y1={ty} x2={tx} y2={ty - 26} stroke="#A33A2B" strokeWidth={4} />
          <Circle cx={tx} cy={ty - 30} r={10} fill="#A33A2B" stroke="#fff" strokeWidth={3} />
        </G>
        <Circle cx={hx} cy={hy} r={16} fill="rgba(27,94,191,0.18)" />
        <Circle cx={hx} cy={hy} r={9} fill="#2F6FDE" stroke="#fff" strokeWidth={3} />
      </Svg>
    </View>
  );
}

function PathD({ d }: { d: string }) {
  return <Path d={d} stroke="#FFFFFF" strokeWidth={3.5} strokeLinecap="round" fill="none" />;
}
