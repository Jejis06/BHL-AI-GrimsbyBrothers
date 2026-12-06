import { useEffect, useRef, useState } from "react";
import type { Profile, SearchStep } from "@kotwica/core";
import type { SearchResult, SyncApi } from "./api";
import { StreetMap, type MapPin } from "./StreetMap";

const KIND_LABEL: Record<SearchStep["kind"], string> = { call: "Telefon", stay: "Dom", go: "Sprawdź", police: "112" };

/**
 * Tryb kryzysowy opiekuna: plan poszukiwań ułożony przez Tropiciela (ranking), Łącznika (kogo poprosić),
 * Nawigatora (trasa obejścia po ulicach) i Kronikarza (raport). Kroki do odhaczania, mapa z trasą.
 */
export function SearchView({ api, profile, autoRun = false }: { api: SyncApi; profile: Profile; autoRun?: boolean }) {
  const [r, setR] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Record<number, boolean>>({});
  const reportRef = useRef<HTMLElement>(null);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      setR(await api.search());
      setDone({});
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (autoRun) void run();
  }, [autoRun]); // eslint-disable-line react-hooks/exhaustive-deps

  const home = profile.places.find((p) => p.kind === "home");
  const steps = r?.plan.steps ?? [];
  const pins: MapPin[] = r
    ? [
        ...(home ? [{ id: "home", lat: home.lat, lng: home.lng, label: "Dom", color: "#1F4D3A", kind: "home" as const }] : []),
        ...steps
          .filter((s) => s.kind === "go" && s.lat !== undefined && s.lng !== undefined)
          .map((s) => ({
            id: `step-${s.n}`,
            lat: s.lat!,
            lng: s.lng!,
            label: `${s.title.replace(/^Idź: /, "").replace(/ — \d+%$/, "")} · ${Math.round((s.probability ?? 0) * 100)}%`,
            color: done[s.n] ? "#9DB8A8" : "#C4532F",
            r: 13,
            badge: String(s.n),
          })),
        ...steps
          .filter((s) => s.kind === "call" && s.contactId)
          .flatMap((s) => {
            const place = profile.places.find((p) => p.kind === "friend" && s.source.includes(`profile.places[${p.id}]`));
            return place ? [{ id: `helper-${s.n}`, lat: place.lat, lng: place.lng, label: `${s.title.replace(/^Zadzwoń do: /, "")} — pomoc`, color: "#2B6A4F", r: 9, badge: String(s.n) }] : [];
          }),
      ]
    : [];
  const doneCount = steps.filter((s) => done[s.n]).length;

  return (
    <>
      <div className="hero">
        <div>
          <p className="eyebrow" style={{ color: "var(--terra)" }}>TRYB KRYZYSOWY · OFFLINE</p>
          <h1>Plan poszukiwań taty</h1>
          <p>
            {r
              ? `Ułożony na tym komputerze o ${r.now.slice(11, 16)} · ostatnia pozycja: ${r.lastKnown ? `${r.lastKnown.ts.slice(8, 10)}.${r.lastKnown.ts.slice(5, 7)} ${r.lastKnown.ts.slice(11, 16)}` : "brak"} · dane taty nie opuszczają domu`
              : "Program łączy plan dnia, nawyki, historię miejsc i bliskich w konkretne kroki."}
          </p>
        </div>
        <button className="btn-terra" onClick={run} disabled={busy}>
          {busy ? "Układam plan…" : r ? "Przelicz plan" : "Ułóż plan poszukiwań"}
        </button>
      </div>
      {err && <section><p className="err">{err}</p></section>}

      {r && (
        <>
          <div className="dash">
            <div className="col">
              <section className="plan">
                <div className="card-head">
                  <div>
                    <h2>Co robić teraz — krok po kroku</h2>
                    <span className="sub">
                      Obejście: {(r.plan.totalM / 1000).toFixed(1).replace(".", ",")} km pieszo, ok. {r.plan.totalMin} min · zrobione {doneCount}/{steps.length}
                    </span>
                  </div>
                </div>
                <ol className="steps">
                  {steps.map((s) => (
                    <li key={s.n} className={`step ${s.kind} ${done[s.n] ? "done" : ""}`}>
                      <span className="num">{s.n}</span>
                      <div className="body">
                        <span className="kind">{KIND_LABEL[s.kind]}</span>
                        <h3>{s.title}</h3>
                        <p>{s.detail}</p>
                        {s.lookFor && (
                          <p className="lookfor">
                            <b>Czego szukać:</b> {s.lookFor}
                          </p>
                        )}
                        <div className="actions">
                          {s.phone && (
                            <a className={s.kind === "police" ? "btn-terra small" : "btn-ghost"} href={`tel:${s.phone.replace(/\s/g, "")}`}>
                              Zadzwoń {s.phone}
                            </a>
                          )}
                          {s.kind === "police" && (
                            <button className="btn-ghost" onClick={() => reportRef.current?.scrollIntoView({ behavior: "smooth" })}>
                              Pokaż raport dla policji
                            </button>
                          )}
                          <label className="check">
                            <input type="checkbox" checked={!!done[s.n]} onChange={(e) => setDone({ ...done, [s.n]: e.target.checked })} /> zrobione
                          </label>
                        </div>
                        <span className="src">{s.source.slice(0, 3).join(", ")}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
            <div className="col">
              <section>
                <div className="card-head">
                  <div>
                    <h2>Trasa obejścia</h2>
                    <span className="sub">Po prawdziwych ulicach, liczona offline (ten sam graf co Nawigator w telefonie)</span>
                  </div>
                </div>
                <div className="mapbox">
                  <StreetMap pins={pins} lines={[{ points: r.plan.route, color: "#C4532F", width: 4 }]} focus={[...pins, ...r.plan.route]} />
                </div>
              </section>
              <section>
                <details>
                  <summary>
                    <b>Dlaczego te miejsca?</b> <span className="sub">ranking Tropiciela ze źródłami</span>
                  </summary>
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
                </details>
              </section>
            </div>
          </div>
          <section className="report" ref={reportRef}>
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
