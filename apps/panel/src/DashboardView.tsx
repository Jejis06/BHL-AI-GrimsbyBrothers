import { useEffect, useMemo, useState } from "react";
import { honorific, plPlural, type Profile } from "@kotwica/core";
import type { Analytics, DayRow, SyncApi } from "./api";
import { StreetMap, type MapPin } from "./StreetMap";
import { Icon, type IconName } from "./icons";
import { caregiverOf, dayMonth, fromDay, longDate, timeOf, vocative, weekdayOf, weekdayPlural } from "./people";

const KIND_ICON: Record<string, IconName> = { home: "home", park: "leaf", church: "church", shop: "shop", clinic: "clinic", friend: "heart" };

/**
 * Pulpit opiekuna: stan synchronizacji, mapa miejsc (lub wczorajsza trasa), ulubione miejsca, czas poza domem,
 * wnioski z historii i plan na jutro. Wszystkie liczby z /analytics (kod liczy, nie model), każda sekcja ze źródłem.
 */
export function DashboardView({ api, profile, onProfile, onMissing, onTomorrow }: { api: SyncApi; profile: Profile; onProfile: (change: (fresh: Profile) => Profile) => Promise<void>; onMissing: () => void; onTomorrow: () => void }) {
  const [a, setA] = useState<Analytics | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<"places" | "yesterday">("places");
  const [range, setRange] = useState<7 | 14>(14);
  const [naming, setNaming] = useState<Record<string, string>>({});

  useEffect(() => {
    api.analytics().then(setA).catch((e: Error) => setErr(e.message));
  }, [api, profile.version]);

  const me = caregiverOf(profile);
  const female = honorific(profile) === "Pani";
  const parent = female ? "mama" : "tata";
  const parentGen = female ? "mamy" : "taty";
  const Parent = female ? "Mama" : "Tata";

  if (err) return <section><p className="err">{err}</p></section>;
  if (!a) return <section><p className="muted">Liczę statystyki z dziennika…</p></section>;

  const home = profile.places.find((p) => p.kind === "home");
  const placeById = new Map(profile.places.map((p) => [p.id, p]));
  const maxMin = Math.max(...a.learned.map((l) => l.totalMinutes), 1);
  const fresh = a.learned.filter((l) => !l.matchedPlaceId);

  const pins: MapPin[] = [
    ...profile.places.map((p) => {
      const l = a.learned.find((x) => x.matchedPlaceId === p.id);
      return { id: p.id, lat: p.lat, lng: p.lng, label: p.name, color: "#1F4D3A", kind: p.kind === "home" ? ("home" as const) : ("known" as const), r: l ? 5 + 6 * Math.sqrt(l.totalMinutes / maxMin) : 5 };
    }),
    ...fresh.map((l) => ({ id: l.id, lat: l.lat, lng: l.lng, label: "Nowe miejsce", color: "#C4532F", kind: "new" as const, r: 5 + 6 * Math.sqrt(l.totalMinutes / maxMin) })),
  ];

  const stale = a.lastSample ? Date.parse(a.now) - Date.parse(a.lastSample.ts) > 36 * 3600_000 : true;

  async function confirm(id: string) {
    const l = a!.learned.find((x) => x.id === id)!;
    const name = (naming[id] ?? "").trim();
    if (!name) return setNaming({ ...naming, [id]: naming[id] ?? "" });
    await onProfile((fresh) => ({
      ...fresh,
      places: [...fresh.places, { id: `pl_${Date.now().toString(36)}`, name, kind: "other", address: "", lat: l.lat, lng: l.lng, radiusM: l.radiusM, description: "Miejsce wykryte z historii i zatwierdzone przez opiekuna.", source: "learned", confirmed: true }],
    }));
  }

  return (
    <>
      <div className="hero">
        <div>
          <p className="eyebrow">RAZEM W DRODZE DO DOMU</p>
          <h1>Dzień dobry{me ? `, ${vocative(me.firstName)}` : ""}</h1>
          <p>
            {longDate(a.now)} · Zobacz, co słychać u {parentGen}.
          </p>
        </div>
        <button className="btn-terra" onClick={onMissing}>
          <Icon name="navigation" /> {Parent} nie wrócił{female ? "a" : ""} <Icon name="arrow" />
        </button>
      </div>

      <div className={`banner ${stale ? "stale" : ""}`}>
        <Icon name={stale ? "clock" : "check"} size={22} className={stale ? "hl" : "ok"} />
        {a.lastSample ? (
          <>
            <b>{stale ? `Dawno nie było danych z telefonu` : `Dziennik ${parentGen} jest aktualny`}</b>
            <span>· Ostatnie dane {fromDay(a.lastSample.ts)}</span>
          </>
        ) : (
          <b>Telefon jeszcze nie przesłał danych — sparuj go w zakładce „Parowanie telefonu”.</b>
        )}
        <span className="right">
          <Icon name="shield" size={16} /> Przesyłane tylko w domowym Wi-Fi
        </span>
      </div>

      <div className="dash">
        <div className="col">
          <div className="card">
            <div className="card-head">
              <div>
                <h2>Świat {parentGen}, blisko domu</h2>
                <div className="sub">Miejsca i codzienne ścieżki · ostatnie 14 dni</div>
              </div>
              <div className="seg">
                <button className={mapMode === "places" ? "on" : ""} onClick={() => setMapMode("places")}>Miejsca</button>
                <button className={mapMode === "yesterday" ? "on" : ""} onClick={() => setMapMode("yesterday")}>Wczorajsza trasa</button>
              </div>
            </div>
            <div className="mapbox">
              <StreetMap
                pins={mapMode === "places" ? pins : pins.filter((p) => p.kind === "home")}
                lines={mapMode === "yesterday" ? [{ points: a.yesterday.samples, color: "#C4532F", width: 3, dashed: false }] : []}
                focus={mapMode === "yesterday" && a.yesterday.samples.length ? [...a.yesterday.samples, ...(home ? [home] : [])] : undefined}
                height={480}
              />
            </div>
            <div className="card-foot">
              {mapMode === "places" ? (
                <>
                  <span className="legend"><i style={{ background: "#1F4D3A" }} />Znane miejsce</span>
                  <span className="legend"><i style={{ background: "#C4532F" }} />Nowe miejsce</span>
                  <span>Wielkość punktu = czas pobytu</span>
                </>
              ) : (
                <span>
                  Trasa z {dayMonth(a.yesterday.date)} · {plPlural(a.yesterday.samples.length, "punkt", "punkty", "punktów")} z telefonu
                </span>
              )}
            </div>
            {mapMode === "places" &&
              fresh.map((l) => {
                const peak = l.hours.indexOf(Math.max(...l.hours));
                return (
                  <div className="callout" key={l.id}>
                    <span className="hl"><Icon name="pin" size={26} /></span>
                    <div>
                      <b>{Parent} odkrył{female ? "a" : ""} nowe miejsce</b>
                      <p>
                        {plPlural(l.visits, "wizyta", "wizyty", "wizyt")}, zwykle ok. {peak}:00. Nawigator poprowadzi tam dopiero po zatwierdzeniu.
                      </p>
                      {naming[l.id] !== undefined && (
                        <input autoFocus placeholder="Nazwa, np. Ławka przy kawiarni" value={naming[l.id]} onChange={(e) => setNaming({ ...naming, [l.id]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void confirm(l.id)} aria-label="Nazwa miejsca" />
                      )}
                    </div>
                    <button className="btn-ghost" onClick={() => void confirm(l.id)}>
                      {naming[l.id] !== undefined ? "Zapisz" : "Zatwierdź i nazwij"} <Icon name="arrowUp" size={16} />
                    </button>
                  </div>
                );
              })}
          </div>

          <AwayChart days={a.days} range={range} setRange={setRange} />
        </div>

        <div className="col">
          <div className="card">
            <div className="card-head">
              <h2>Ulubione miejsca</h2>
              <span className="sub">14 dni</span>
            </div>
            <ul className="places">
              {[...a.learned]
                .sort((x, y) => y.totalMinutes - x.totalMinutes)
                .slice(0, 7)
                .map((l) => {
                  const pl = l.matchedPlaceId ? placeById.get(l.matchedPlaceId) : undefined;
                  const h = l.totalMinutes / 60;
                  return (
                    <li key={l.id}>
                      <span className={`ico ${pl ? "" : "new"}`}>
                        <Icon name={(pl && KIND_ICON[pl.kind]) || "pin"} />
                      </span>
                      <div>
                        <b>{pl?.name ?? l.name ?? "Nowe miejsce"}</b>
                        <div className="meta">
                          {plPlural(l.visits, "wizyta", "wizyty", "wizyt")}
                          {pl ? "" : " · do zatwierdzenia"}
                        </div>
                        <div className="meter"><i style={{ width: `${Math.max(4, (l.totalMinutes / maxMin) * 100)}%`, background: pl ? undefined : "#C4532F" }} /></div>
                      </div>
                      <span className="hours">{h >= 1 ? `${Math.round(h)} h` : `${Math.round(l.totalMinutes)} min`}</span>
                    </li>
                  );
                })}
            </ul>
            <div className="card-foot">
              <span className="src"><Icon name="db" size={14} /> history.places · ostatnie 14 dni</span>
            </div>
          </div>

          <Insights a={a} parent={parent} />

          <div className="card">
            <div className="card-head">
              <h2>Jutro, {a.tomorrow.date ? longDate(`${a.tomorrow.date}T12:00`).split(",")[0]!.toLowerCase() : ""}</h2>
              <button className="link" onClick={onTomorrow} aria-label="Plan na jutro">
                <Icon name="arrow" size={22} />
              </button>
            </div>
            <ul className="plan">
              {a.tomorrow.items.slice(0, 5).map((i) => {
                const t = profile.tasks.find((x) => x.id === i.id);
                return (
                  <li key={i.id}>
                    <time>{i.time}</time>
                    <div>
                      <b>{i.title}</b>
                      {t?.source === "patient" && <span className="tag">dodał{female ? "a" : ""} {parent}</span>}
                      <div className="meta">{i.placeName ?? <span className="warn">brak miejsca</span>}</div>
                    </div>
                  </li>
                );
              })}
              {a.tomorrow.items.length === 0 && <li><span /><span className="muted">Brak planów na jutro.</span></li>}
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}

/** Czas poza domem — linia z punktami; czerwone punkty = dni z alarmem. */
function AwayChart({ days, range, setRange }: { days: DayRow[]; range: 7 | 14; setRange: (r: 7 | 14) => void }) {
  const ds = days.slice(-range);
  const avg = ds.length ? Math.round(ds.reduce((s, d) => s + d.minutesAway, 0) / ds.length) : 0;
  const W = 640, H = 210, L = 44, R = 12, T = 14, B = 30;
  const max = Math.max(60, ...ds.map((d) => d.minutesAway));
  const top = Math.ceil(max / 60) * 60;
  const x = (i: number) => L + (ds.length <= 1 ? 0 : (i * (W - L - R)) / (ds.length - 1));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const line = ds.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d.minutesAway).toFixed(1)}`).join("");
  const area = ds.length ? `${line}L${x(ds.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z` : "";
  const ticks = useMemo(() => [0, top / 3, (2 * top) / 3, top].map(Math.round), [top]);
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Czas poza domem</h2>
          <div className="kpi">
            <b>{avg} min</b>
            <span>średnio dziennie</span>
          </div>
        </div>
        <div className="seg">
          <button className={range === 7 ? "on" : ""} onClick={() => setRange(7)}>7 dni</button>
          <button className={range === 14 ? "on" : ""} onClick={() => setRange(14)}>14 dni</button>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Minuty poza domem w kolejnych dniach">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#E3E8E4" strokeDasharray={t ? "3 4" : undefined} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#8A968F">{t} min</text>
          </g>
        ))}
        <path d={area} fill="#E2EFE7" opacity={0.8} />
        <path d={line} fill="none" stroke="#1F4D3A" strokeWidth={2.2} strokeLinejoin="round" />
        {ds.map((d, i) => (
          <g key={d.date}>
            <circle cx={x(i)} cy={y(d.minutesAway)} r={d.alarms ? 5 : 4} fill={d.alarms ? "#C4532F" : "#fff"} stroke={d.alarms ? "#fff" : "#1F4D3A"} strokeWidth={2}>
              <title>{`${dayMonth(d.date)}: ${d.minutesAway} min poza domem${d.alarms ? `, alarmy: ${d.alarms}` : ""}`}</title>
            </circle>
            <text x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="#8A968F">{`${Number(d.date.slice(8, 10))}.${Number(d.date.slice(5, 7))}`}</text>
          </g>
        ))}
      </svg>
      <div className="card-foot">
        <span className="legend"><i style={{ background: "#1F4D3A" }} />Czas poza domem</span>
        <span className="legend"><i style={{ background: "#C4532F" }} />Dzień z alarmem</span>
        <span className="src"><Icon name="db" size={14} /> history.daily_activity · {ds.length ? `${dayMonth(ds[0]!.date)} – ${dayMonth(ds[ds.length - 1]!.date)}` : "brak danych"}</span>
      </div>
    </div>
  );
}

/** Wnioski liczone kodem z historii (bez modelu): najbardziej aktywny dzień tygodnia i nocne wyjścia. */
function Insights({ a, parent }: { a: Analytics; parent: string }) {
  const items: { icon: IconName; title: string; text: string; src: string }[] = [];
  const byDow = new Map<number, number[]>();
  for (const d of a.days) byDow.set(weekdayOf(d.date), [...(byDow.get(weekdayOf(d.date)) ?? []), d.minutesAway]);
  const avgAll = a.days.reduce((s, d) => s + d.minutesAway, 0) / Math.max(1, a.days.length);
  const best = [...byDow.entries()].map(([dow, xs]) => ({ dow, avg: xs.reduce((s, v) => s + v, 0) / xs.length })).sort((p, q) => q.avg - p.avg)[0];
  if (best && best.avg > avgAll * 1.15) {
    items.push({
      icon: "calendar",
      title: `${weekdayPlural(best.dow)} są bardziej aktywne`,
      text: `${parent[0]!.toUpperCase()}${parent.slice(1)} spędza wtedy średnio ${Math.round(best.avg)} min poza domem (zwykle ${Math.round(avgAll)} min).`,
      src: "history.daily_activity",
    });
  }
  const night = a.alarms.filter((e) => e.type === "trigger_fired" && String((e.payload as { trigger?: string }).trigger).startsWith("T4"));
  const nightDays = [...new Map(night.map((e) => [e.ts.slice(0, 10), e])).values()];
  if (nightDays.length) {
    const dates = nightDays.map((e) => dayMonth(e.ts));
    const list = dates.length > 1 ? `${dates.slice(0, -1).join(", ")} i ${dates[dates.length - 1]}` : dates[0];
    items.push({
      icon: "clock",
      title: `${plPlural(nightDays.length, "nocne wyjście", "nocne wyjścia", "nocnych wyjść")} w 2 tygodnie`,
      text: `${list}, ok. ${timeOf(nightDays[nightDays.length - 1]!.ts)}. Warto porozmawiać o tym z lekarzem.`,
      src: `history.alarms[${nightDays.length}]`,
    });
  }
  const fresh = a.learned.filter((l) => !l.matchedPlaceId).length;
  if (fresh) items.push({ icon: "pin", title: `${plPlural(fresh, "nowe miejsce", "nowe miejsca", "nowych miejsc")} w historii`, text: "Zatwierdź je na mapie, żeby Nawigator mógł tam prowadzić.", src: "history.places" });
  if (!items.length) return null;
  return (
    <div className="card insights">
      <h2>
        <Icon name="sparkle" size={22} /> Warto wiedzieć
      </h2>
      {items.map((i) => (
        <div className="insight" key={i.title}>
          <span className="ic"><Icon name={i.icon} /></span>
          <div>
            <b>{i.title}</b>
            <p>{i.text}</p>
            <span className="src"><Icon name="db" size={14} /> {i.src}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
