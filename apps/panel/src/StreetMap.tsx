import { useMemo } from "react";
import type { StreetGraphFile } from "@kotwica/core";
import graphJson from "../../../data/osm/mokotow.graph.json";

const graph = graphJson as unknown as StreetGraphFile;

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  color: string;
  /** Promień kropki w px. */
  r?: number;
  /** Tekst w środku (np. „1”). */
  badge?: string;
}

export interface MapLine {
  points: { lat: number; lng: number }[];
  color: string;
  width?: number;
  dashed?: boolean;
}

/**
 * Mapa ulic z wycinka OSM (ten sam graf co Nawigator na telefonie), rysowana jako SVG, offline.
 * Ulice w 4 grubościach wg rodzaju drogi, pinezki i linie (ślad, trasa) na wierzchu.
 */
export function StreetMap({ pins, lines = [], height = 560, focus }: { pins: MapPin[]; lines?: MapLine[]; height?: number; focus?: { lat: number; lng: number }[] }) {
  const width = 900;
  const view = useMemo(() => {
    const pts = focus?.length ? focus : pins;
    let s = 90, n = -90, w = 180, e = -180;
    for (const p of pts) {
      s = Math.min(s, p.lat); n = Math.max(n, p.lat);
      w = Math.min(w, p.lng); e = Math.max(e, p.lng);
    }
    // minimalny zasięg (ok. 700 × 700 m) i zapas na etykiety po prawej stronie pinezek
    const cLat = (s + n) / 2, cLng = (w + e) / 2;
    if (n - s < 0.0065) { s = cLat - 0.00325; n = cLat + 0.00325; }
    if (e - w < 0.0105) { w = cLng - 0.00525; e = cLng + 0.00525; }
    const padLat = Math.max(0.0012, (n - s) * 0.1);
    const padLng = Math.max(0.002, (e - w) * 0.08);
    s -= padLat; n += padLat; w -= padLng; e += padLng + (e - w) * 0.18;
    // zachowaj proporcje (lng skrócone o cos(lat))
    const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
    const geoW = (e - w) * k;
    const geoH = n - s;
    const scale = Math.min(width / geoW, height / geoH);
    const offX = (width - geoW * scale) / 2;
    const offY = (height - geoH * scale) / 2;
    const x = (lng: number) => offX + (lng - w) * k * scale;
    const y = (lat: number) => offY + (n - lat) * scale;
    return { s, n, w, e, x, y };
  }, [pins, focus, height]);

  const streets = useMemo(() => {
    const paths = ["", "", "", ""];
    const { s, n, w, e, x, y } = view;
    const N = graph.nodes;
    for (let i = 0; i < graph.edges.length; i += 3) {
      const a = graph.edges[i]!;
      const b = graph.edges[i + 1]!;
      const la = N[2 * a]!, ga = N[2 * a + 1]!, lb = N[2 * b]!, gb = N[2 * b + 1]!;
      if ((la < s || la > n || ga < w || ga > e) && (lb < s || lb > n || gb < w || gb > e)) continue;
      const kind = graph.kinds?.[i / 3] ?? 1;
      paths[kind] += `M${x(ga).toFixed(1)} ${y(la).toFixed(1)}L${x(gb).toFixed(1)} ${y(lb).toFixed(1)}`;
    }
    return paths;
  }, [view]);

  const { x, y } = view;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="map" role="img" aria-label="Mapa okolicy z miejscami pacjenta">
      <rect width={width} height={height} fill="#F3EFE4" />
      <path d={streets[3]} stroke="#E2DACB" strokeWidth={1} fill="none" />
      <path d={streets[2]} stroke="#D8CFBD" strokeWidth={1} strokeDasharray="3 2" fill="none" />
      <path d={streets[1]} stroke="#FFFFFF" strokeWidth={3.5} fill="none" strokeLinecap="round" />
      <path d={streets[0]} stroke="#F7E1B5" strokeWidth={6} fill="none" strokeLinecap="round" />
      {lines.map((l, i) => (
        <polyline
          key={i}
          points={l.points.map((p) => `${x(p.lng).toFixed(1)},${y(p.lat).toFixed(1)}`).join(" ")}
          fill="none"
          stroke={l.color}
          strokeWidth={l.width ?? 3}
          strokeDasharray={l.dashed ? "6 5" : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.9}
        />
      ))}
      {pins.map((p) => (
        <g key={p.id}>
          <circle cx={x(p.lng)} cy={y(p.lat)} r={p.r ?? 8} fill={p.color} stroke="#14213D" strokeWidth={1.5} opacity={0.92} />
          {p.badge && (
            <text x={x(p.lng)} y={y(p.lat) + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill="#14213D">
              {p.badge}
            </text>
          )}
          <text x={x(p.lng) + (p.r ?? 8) + 4} y={y(p.lat) + 4} fontSize={13} fill="#14213D" stroke="#F3EFE4" strokeWidth={3} paintOrder="stroke">
            {p.label}
          </text>
        </g>
      ))}
      <text x={width - 8} y={height - 8} textAnchor="end" fontSize={11} fill="#6B7280">
        © OpenStreetMap contributors (ODbL)
      </text>
    </svg>
  );
}
