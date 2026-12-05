import { useState } from "react";
import type { Profile } from "@kotwica/core";
import type { SearchResult, SyncApi } from "./api";
import { StreetMap, type MapPin } from "./StreetMap";

export function SearchView({ api, profile }: { api: SyncApi; profile: Profile }) {
  const [r, setR] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      setR(await api.search());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const home = profile.places.find((p) => p.kind === "home");
  const pins: MapPin[] = r
    ? [
        ...(home ? [{ id: "home", lat: home.lat, lng: home.lng, label: "Dom", color: "#2F6FDE", r: 7 }] : []),
        ...r.ranked.map((x, i) => ({ id: x.id, lat: x.lat, lng: x.lng, label: `${x.label} — ${Math.round(x.probability * 100)}%`, color: i === 0 ? "#D9480F" : "#F2A541", r: 9 + 18 * x.probability, badge: String(i + 1) })),
      ]
    : [];
  return (
    <>
      <section>
        <h2>Tropiciel: gdzie może być tata?</h2>
        <p className="muted">Działa offline na tym komputerze. Liczy z planu dnia, nawyków, historii częstych miejsc i ostatniej znanej pozycji. Dane taty nie opuszczają domu.</p>
        <button className="primary" onClick={run} disabled={busy}>{busy ? "Liczę…" : "Gdzie może być tata?"}</button>
        {err && <p className="err">{err}</p>}
      </section>
      {r && (
        <>
          <section>
            <div className="split">
              <StreetMap pins={pins} lines={r.lastKnown && home ? [{ points: [home, r.lastKnown], color: "#6B7280", width: 1.5, dashed: true }] : []} />
              <div className="side">
                <h3>Od czego zacząć</h3>
                <ol className="ranked">
                  {r.ranked.map((x) => (
                    <li key={x.id}>
                      <b>{x.label}</b> — {Math.round(x.probability * 100)}%
                      <br />
                      <span className="muted">{x.reasons.join("; ")}</span>
                      <br />
                      <code className="src">{x.source.join(", ")}</code>
                    </li>
                  ))}
                </ol>
                {r.lastKnown && <p className="muted">Ostatnia znana pozycja: {r.lastKnown.ts.slice(0, 10)} {r.lastKnown.ts.slice(11, 16)}.</p>}
              </div>
            </div>
          </section>
          <section className="report">
            <div className="bar">
              <h2 style={{ margin: 0 }}>Raport dla policji</h2>
              <button className="small" onClick={() => window.print()}>Drukuj / PDF</button>
              <button className="small" onClick={() => navigator.clipboard?.writeText(r.reportText)}>Kopiuj tekst</button>
            </div>
            <pre className="print">{r.reportText}</pre>
          </section>
        </>
      )}
    </>
  );
}
