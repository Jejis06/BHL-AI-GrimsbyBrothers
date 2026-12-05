import { useState } from "react";
import { PlaceKindSchema, safeParseProfile, type Profile } from "@kotwica/core";

type Row = Record<string, unknown>;
type ColType = "text" | "number" | "days" | "select" | "datetime" | "textarea";
interface Col {
  key: string;
  label: string;
  type?: ColType;
  options?: readonly string[];
  width?: number;
}

/** Edytowalna tabela dla tablic profilu (kontakty, miejsca, nawyki, zadania, leki). */
function ArrayEditor({ title, rows, cols, onChange, newRow }: { title: string; rows: Row[]; cols: Col[]; onChange: (rows: Row[]) => void; newRow: () => Row }) {
  const set = (i: number, key: string, value: unknown) => {
    const next = rows.map((r, j) => {
      if (j !== i) return r;
      const copy = { ...r };
      if (value === "" || value === undefined || (typeof value === "number" && Number.isNaN(value))) delete copy[key];
      else copy[key] = value;
      return copy;
    });
    onChange(next);
  };
  const cell = (r: Row, i: number, c: Col) => {
    const v = r[c.key];
    switch (c.type) {
      case "number":
        return <input type="number" step="any" value={typeof v === "number" ? v : ""} onChange={(e) => set(i, c.key, e.target.value === "" ? "" : Number(e.target.value))} />;
      case "days":
        return (
          <input
            value={Array.isArray(v) ? v.join(",") : ""}
            placeholder="1–7, np. 1,3,5"
            onChange={(e) => set(i, c.key, e.target.value.split(",").map((x) => Number(x.trim())).filter((x) => x >= 1 && x <= 7))}
          />
        );
      case "select":
        return (
          <select value={typeof v === "string" ? v : ""} onChange={(e) => set(i, c.key, e.target.value)}>
            {c.options!.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        );
      case "textarea":
        return <textarea value={typeof v === "string" ? v : ""} onChange={(e) => set(i, c.key, e.target.value)} />;
      default:
        return <input value={typeof v === "string" ? v : ""} placeholder={c.type === "datetime" ? "2026-12-07T09:00:00+01:00" : ""} onChange={(e) => set(i, c.key, e.target.value)} />;
    }
  };
  return (
    <section>
      <h2>{title}</h2>
      <table>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} style={c.width ? { width: c.width } : undefined}>{c.label}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map((c) => (
                <td key={c.key}>{cell(r, i, c)}</td>
              ))}
              <td>
                <button className="small" onClick={() => onChange(rows.filter((_, j) => j !== i))}>usuń</button>
                {i > 0 && (
                  <button className="small" title="wyżej (kolejność dzwonienia)" onClick={() => onChange(rows.map((x, j) => (j === i - 1 ? rows[i]! : j === i ? rows[i - 1]! : x)))}>↑</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="small" onClick={() => onChange([...rows, newRow()])}>+ dodaj</button>
    </section>
  );
}

const nowIso = () => {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const pad = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const local = new Date(d.getTime() + off * 60000).toISOString().slice(0, 19);
  return `${local}${off >= 0 ? "+" : "-"}${pad(Math.floor(off / 60))}:${pad(off % 60)}`;
};
const id = (prefix: string) => `${prefix}${Date.now().toString(36)}`;

export function ProfileEditor({ profile, onSave }: { profile: Profile; onSave: (p: Profile) => Promise<void> }) {
  const [draft, setDraft] = useState<Profile>(profile);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const placeIds = ["", ...draft.places.map((p) => p.id)];
  const up = <K extends keyof Profile>(key: K, value: Profile[K]) => setDraft({ ...draft, [key]: value });
  const idn = draft.identity;
  const pref = draft.preferences;

  const save = async () => {
    const parsed = safeParseProfile(draft);
    if (!parsed.success) {
      setMsg({ ok: false, text: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") });
      return;
    }
    try {
      await onSave(parsed.data);
      setMsg({ ok: true, text: "Zapisano. Telefon pobierze nową wersję przy następnej synchronizacji." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <>
      <div className="bar">
        <button className="primary" onClick={save}>Zapisz profil</button>
        <button className="small" onClick={() => (setDraft(profile), setMsg(null))}>Cofnij zmiany</button>
        {msg && <span className={msg.ok ? "ok" : "err"}>{msg.text}</span>}
      </div>

      <section>
        <h2>Tożsamość</h2>
        <div className="grid">
          {(["firstName", "lastName", "preferredAddress", "birthDate"] as const).map((k) => (
            <label key={k}>
              {{ firstName: "Imię", lastName: "Nazwisko", preferredAddress: "Forma zwracania się", birthDate: "Data urodzenia (RRRR-MM-DD)" }[k]}
              <input value={idn[k]} onChange={(e) => up("identity", { ...idn, [k]: e.target.value })} />
            </label>
          ))}
        </div>
        <label style={{ marginTop: 12 }}>
          Krótkie bio „dla siebie” (2–4 zdania, czytane pacjentowi)
          <textarea value={idn.shortBio} onChange={(e) => up("identity", { ...idn, shortBio: e.target.value })} />
        </label>
      </section>

      <ArrayEditor
        title="Bliscy (kolejność = kolejność dzwonienia)"
        rows={draft.contacts as Row[]}
        onChange={(r) => up("contacts", r as Profile["contacts"])}
        newRow={() => ({ id: id("c_"), name: "", relation: "", phone: "" })}
        cols={[
          { key: "id", label: "id", width: 90 },
          { key: "name", label: "Imię i nazwisko" },
          { key: "relation", label: "Relacja", width: 110 },
          { key: "phone", label: "Telefon", width: 150 },
          { key: "notes", label: "Uwagi" },
        ]}
      />

      <ArrayEditor
        title="Miejsca (współrzędne z OpenStreetMap: prawy klik → „Pokaż adres”)"
        rows={draft.places as Row[]}
        onChange={(r) => up("places", r as Profile["places"])}
        newRow={() => ({ id: id("p_"), name: "", kind: "other", address: "", lat: 52.2297, lng: 21.0122, radiusM: 50, description: "" })}
        cols={[
          { key: "id", label: "id", width: 90 },
          { key: "name", label: "Nazwa" },
          { key: "kind", label: "Typ", type: "select", options: PlaceKindSchema.options, width: 90 },
          { key: "address", label: "Adres" },
          { key: "lat", label: "lat", type: "number", width: 95 },
          { key: "lng", label: "lng", type: "number", width: 95 },
          { key: "radiusM", label: "promień m", type: "number", width: 70 },
          { key: "description", label: "Jak wygląda (opis rozpoznawczy)", type: "textarea" },
        ]}
      />

      <ArrayEditor
        title="Stałe nawyki"
        rows={draft.routines as Row[]}
        onChange={(r) => up("routines", r as Profile["routines"])}
        newRow={() => ({ id: id("r_"), title: "", daysOfWeek: [1, 2, 3, 4, 5], time: "10:00" })}
        cols={[
          { key: "id", label: "id", width: 70 },
          { key: "title", label: "Nawyk" },
          { key: "placeId", label: "Miejsce", type: "select", options: placeIds, width: 110 },
          { key: "daysOfWeek", label: "Dni (1=pon … 7=nd)", type: "days", width: 120 },
          { key: "time", label: "Godz.", width: 70 },
          { key: "durationMin", label: "min", type: "number", width: 60 },
          { key: "notes", label: "Uwagi" },
        ]}
      />

      <ArrayEditor
        title="Zadania"
        rows={draft.tasks as Row[]}
        onChange={(r) => up("tasks", r as Profile["tasks"])}
        newRow={() => ({ id: id("t_"), title: "", dueAt: nowIso(), source: "caregiver", status: "planned", createdAt: nowIso() })}
        cols={[
          { key: "id", label: "id", width: 70 },
          { key: "title", label: "Zadanie" },
          { key: "placeId", label: "Miejsce", type: "select", options: placeIds, width: 110 },
          { key: "dueAt", label: "Termin (ISO z offsetem)", type: "datetime", width: 200 },
          { key: "why", label: "Po co" },
          { key: "status", label: "Status", type: "select", options: ["planned", "active", "done", "cancelled"], width: 100 },
          { key: "source", label: "Dodał", type: "select", options: ["caregiver", "patient"], width: 100 },
        ]}
      />

      <ArrayEditor
        title="Leki (tylko karta ICE)"
        rows={draft.medical.medications as Row[]}
        onChange={(r) => up("medical", { ...draft.medical, medications: r as Profile["medical"]["medications"] })}
        newRow={() => ({ name: "", dose: "", schedule: "" })}
        cols={[
          { key: "name", label: "Lek" },
          { key: "dose", label: "Dawka" },
          { key: "schedule", label: "Kiedy" },
        ]}
      />

      <section>
        <h2>Karta ICE i preferencje</h2>
        <div className="grid">
          <label>
            Alergie (po przecinku)
            <input value={draft.medical.allergies.join(", ")} onChange={(e) => up("medical", { ...draft.medical, allergies: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
          </label>
          <label>
            Choroby (po przecinku)
            <input value={draft.medical.conditions.join(", ")} onChange={(e) => up("medical", { ...draft.medical, conditions: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
          </label>
          <label>
            Grupa krwi
            <input value={draft.medical.bloodType ?? ""} onChange={(e) => up("medical", { ...draft.medical, ...(e.target.value ? { bloodType: e.target.value } : { bloodType: undefined }) })} />
          </label>
          <label>
            Ton
            <select value={pref.tone} onChange={(e) => up("preferences", { ...pref, tone: e.target.value as Profile["preferences"]["tone"] })}>
              <option value="ciepły">ciepły</option>
              <option value="rzeczowy">rzeczowy</option>
            </select>
          </label>
          <label>
            Wielkość czcionki
            <input type="number" step="0.1" value={pref.fontScale} onChange={(e) => up("preferences", { ...pref, fontScale: Number(e.target.value) })} />
          </label>
          {(["morningCheckInTime", "nightStart", "nightEnd"] as const).map((k) => (
            <label key={k}>
              {{ morningCheckInTime: "Poranny check-in", nightStart: "Noc od", nightEnd: "Noc do" }[k]}
              <input value={pref[k]} onChange={(e) => up("preferences", { ...pref, [k]: e.target.value })} />
            </label>
          ))}
          {(["unknownPlaceMin", "movingAwayMin", "lateMin", "snoozeMin"] as const).map((k) => (
            <label key={k}>
              {{ unknownPlaceMin: "T1: nieznane miejsce po (min)", movingAwayMin: "T2: oddalanie przez (min)", lateMin: "T3: spóźnienie po (min)", snoozeMin: "Wyciszenie po odpowiedzi (min)" }[k]}
              <input type="number" value={pref.thresholds[k]} onChange={(e) => up("preferences", { ...pref, thresholds: { ...pref.thresholds, [k]: Number(e.target.value) } })} />
            </label>
          ))}
        </div>
      </section>
    </>
  );
}
