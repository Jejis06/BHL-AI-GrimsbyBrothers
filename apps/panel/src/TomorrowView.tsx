import { useEffect, useState } from "react";
import type { Profile } from "@kotwica/core";
import type { Analytics, SyncApi } from "./api";

export function TomorrowView({ api, profile }: { api: SyncApi; profile: Profile }) {
  const [a, setA] = useState<Analytics | null>(null);
  useEffect(() => {
    api.analytics().then(setA).catch(() => undefined);
  }, [api, profile.version]);
  if (!a) return <section><p>Wczytuję plan…</p></section>;
  const tasks = new Map(profile.tasks.map((t) => [t.id, t]));
  return (
    <section>
      <h2>Plan taty na jutro ({a.tomorrow.date})</h2>
      <p className="muted">Zadania przychodzą z telefonu przy synchronizacji w domowym Wi-Fi. Te, które tata dodał sam, mają oznaczenie.</p>
      <table>
        <thead><tr><th>Godz.</th><th>Co</th><th>Gdzie</th><th>Skąd</th></tr></thead>
        <tbody>
          {a.tomorrow.items.map((i) => {
            const t = i.kind === "task" ? tasks.get(i.id) : undefined;
            return (
              <tr key={i.id}>
                <td>{i.time}</td>
                <td>{i.title}{i.why ? <span className="muted"> — {i.why}</span> : null}</td>
                <td>{i.placeName ?? <span className="warn">brak miejsca</span>}</td>
                <td>{i.kind === "routine" ? "nawyk" : t?.source === "patient" ? <b className="hl">dodane przez tatę</b> : t ? "opiekun" : <span className="muted">z telefonu (odświeżam…)</span>}</td>
              </tr>
            );
          })}
          {a.tomorrow.items.length === 0 && <tr><td colSpan={4}>Brak planów na jutro.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
