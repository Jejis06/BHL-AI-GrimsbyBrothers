import { useEffect, useState } from "react";
import { plPlural, type Profile } from "@kotwica/core";
import type { Analytics, SyncApi } from "./api";
import { StreetMap, type MapPin } from "./StreetMap";

const KIND_COLOR: Record<string, string> = { home: "#2F6FDE", clinic: "#2E9E6B", shop: "#E8A33D", friend: "#C2557A", church: "#7B61C9", park: "#4DA34D", other: "#8A8A8A" };

export function AnalyticsView({ api, profile, onProfile }: { api: SyncApi; profile: Profile; onProfile: (p: Profile) => Promise<void> }) {
  const [a, setA] = useState<Analytics | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    api.analytics().then(setA).catch((e: Error) => setErr(e.message));
  }, [api, profile.version]);
  if (err) return <section><p className="err">{err}</p></section>;
  if (!a) return <section><p>Liczę statystyki z dziennika…</p></section>;

  const maxH = Math.max(...a.learned.map((l) => l.totalMinutes), 1);
  const pins: MapPin[] = [
    ...profile.places.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, label: p.name, color: KIND_COLOR[p.kind] ?? "#888", r: 7 })),
    ...a.learned
      .filter((l) => !l.matchedPlaceId)
      .map((l) => ({ id: l.id, lat: l.lat, lng: l.lng, label: `Nowe miejsce? (${plPlural(l.visits, "wizyta", "wizyty", "wizyt")})`, color: "#F2A541", r: 6 + 10 * Math.sqrt(l.totalMinutes / maxH) })),
  ];
  const maxAway = Math.max(...a.days.map((d) => d.minutesAway), 60);
  const fresh = a.learned.filter((l) => !l.matchedPlaceId);

  const confirm = async (id: string, name: string) => {
    const l = a.learned.find((x) => x.id === id)!;
    if (!name.trim()) return;
    await onProfile({
      ...profile,
      places: [...profile.places, { id: `pl_${Date.now().toString(36)}`, name, kind: "other", address: "", lat: l.lat, lng: l.lng, radiusM: l.radiusM, description: "Miejsce wykryte z historii i zatwierdzone przez opiekuna.", source: "learned", confirmed: true }],
    });
  };

  return (
    <>
      <section>
        <h2>Gdzie tata bywa (ostatnie 14 dni)</h2>
        <div className="split">
          <StreetMap pins={pins} lines={[{ points: a.yesterday.samples, color: "#C2557A", width: 2.5, dashed: true }]} />
          <div className="side">
            <h3>Częste miejsca</h3>
            <table>
              <thead><tr><th>Miejsce</th><th>Wizyty</th><th>Godz.</th></tr></thead>
              <tbody>
                {a.learned.map((l) => (
                  <tr key={l.id}>
                    <td>{l.name ?? <b className="hl">nowe miejsce</b>}</td>
                    <td>{l.visits}</td>
                    <td>{Math.round(l.totalMinutes / 60)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {fresh.map((l) => (
              <p key={l.id} className="hint">
                Wykryto nowe miejsce ({plPlural(l.visits, "wizyta", "wizyty", "wizyt")}, zwykle ok. {l.hours.indexOf(Math.max(...l.hours))}:00).
                <br />
                <input value={names[l.id] ?? "Ławka przy kawiarni"} onChange={(e) => setNames({ ...names, [l.id]: e.target.value })} aria-label="Nazwa miejsca" />{" "}
                <button className="small" onClick={() => confirm(l.id, names[l.id] ?? "Ławka przy kawiarni")}>Zatwierdź i nazwij</button>
                <br />
                <span className="muted">Dopiero po zatwierdzeniu Nawigator może tam prowadzić.</span>
              </p>
            ))}
            <p className="muted">Różowa przerywana linia: wczorajsza trasa ({a.yesterday.date}).</p>
          </div>
        </div>
      </section>
      <section>
        <h2>Czas poza domem i alarmy</h2>
        <div className="bars">
          {a.days.map((d) => (
            <div key={d.date} className="daybar" title={`${d.date}: ${d.minutesAway} min poza domem, alarmy: ${d.alarms}`}>
              <div className="fill" style={{ height: `${(d.minutesAway / maxAway) * 140}px` }} />
              {d.alarms > 0 && <div className="alarm">{d.alarms}</div>}
              <span>{d.date.slice(8, 10)}.{d.date.slice(5, 7)}</span>
            </div>
          ))}
        </div>
        <p className="muted">Słupek: minuty poza domem w danym dniu. Czerwona kropka: liczba alarmów (np. wyjście w nocy).</p>
      </section>
    </>
  );
}
