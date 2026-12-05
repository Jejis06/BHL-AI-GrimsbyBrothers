/**
 * Pomocnicze funkcje czasu bez bibliotek strefowych.
 * Konwencja: czasy w profilu i kontekście zapisujemy jako ISO z LOKALNYM offsetem
 * (np. "2026-12-06T10:00:00+01:00"). Wtedy data/godzina ścienna = wycinek napisu.
 * Na urządzeniu używaj toLocalIso(new Date()).
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** Date → ISO z lokalnym offsetem urządzenia, np. 2026-12-06T09:05:00+01:00. */
export function toLocalIso(d: Date): string {
  const offMin = -d.getTimezoneOffset();
  const sign = offMin >= 0 ? "+" : "-";
  const abs = Math.abs(offMin);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** "YYYY-MM-DD" (data ścienna) z ISO. */
export function localDate(iso: string): string {
  return iso.slice(0, 10);
}

/** "HH:MM" (godzina ścienna) z ISO. */
export function localTime(iso: string): string {
  return iso.slice(11, 16);
}

/** Dzień tygodnia ISO: 1 = poniedziałek … 7 = niedziela. */
export function isoDayOfWeek(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

export function minutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

/** Czy godzina "HH:MM" mieści się w oknie [start, end), także przez północ (22:00–06:00). */
export function isWithinWindow(time: string, start: string, end: string): boolean {
  const t = minutesOfDay(time);
  const s = minutesOfDay(start);
  const e = minutesOfDay(end);
  return s <= e ? t >= s && t < e : t >= s || t < e;
}

/** Różnica w minutach (b − a) między dwoma znacznikami ISO. */
export function diffMinutes(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / 60000;
}

export const DAY_NAMES_PL: Record<number, string> = {
  1: "poniedziałek",
  2: "wtorek",
  3: "środa",
  4: "czwartek",
  5: "piątek",
  6: "sobota",
  7: "niedziela",
};

/** "YYYY-MM-DD" + n dni (kalendarzowo). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** ISO z offsetem przesunięte o n minut, z zachowaniem tego samego offsetu. */
export function addMinutesIso(iso: string, minutes: number): string {
  const offset = /([+-]\d\d:\d\d|Z)$/.exec(iso)?.[1] ?? "Z";
  const offMin = offset === "Z" ? 0 : (offset[0] === "-" ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)));
  const shifted = new Date(Date.parse(iso) + (minutes + offMin) * 60000).toISOString().slice(0, 19);
  return `${shifted}${offset === "Z" ? "Z" : offset}`;
}

// ---------- daty i godziny z wypowiedzi (deterministycznie — małe modele mylą dni tygodnia) ----------

const WEEKDAYS: [RegExp, number][] = [
  [/\bponiedzial/, 1],
  [/\bwtor/, 2],
  [/\bsrod/, 3],
  [/\bczwart/, 4],
  [/\bpiat/, 5],
  [/\bsobot/, 6],
  [/\bniedziel/, 7],
];
const MONTHS = ["stycz", "lut", "marc", "kwie", "maj", "czerw", "lip", "sierp", "wrze", "pazdzier", "listopad", "grud"];

function normalize(s: string): string {
  const map: Record<string, string> = { ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z" };
  return s.toLowerCase().replace(/[ąćęłńóśźż]/g, (c) => map[c] ?? c);
}

/** Wszystkie godziny w tekście: „o 10”, „o 10:30”, „10:00”, „o 3 po południu” → "HH:MM". */
export function timesFromText(text: string): string[] {
  const t = normalize(text);
  const out: string[] = [];
  for (const m of t.matchAll(/(?:\bo\s+(?:godz(?:inie)?\.?\s+)?)?\b(\d{1,2})(?:[:.](\d{2}))?\b(\s*(?:po poludniu|wieczorem|w nocy|rano))?/g)) {
    const hasO = /\bo\s+(?:godz(?:inie)?\.?\s+)?$/.test(t.slice(0, m.index! + m[0].indexOf(m[1]!)));
    if (!hasO && !m[2]) continue; // sama liczba (np. „3 sprawy”) to nie godzina
    let h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (h > 23 || min > 59) continue;
    if (m[3] && /po poludniu|wieczorem/.test(m[3]) && h < 12) h += 12;
    // dzień.miesiąc („10.12”) to data, nie godzina
    if (m[2] && !hasO && /^\d{1,2}\.\d{2}/.test(m[0].trim()) && Number(m[2]) <= 12 && !/[:]/.test(m[0])) continue;
    out.push(`${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`);
  }
  return out;
}

/**
 * Data z wypowiedzi względem „teraz”: dziś, jutro, pojutrze, dzień tygodnia (najbliższy w przód),
 * „10.12”, „10 grudnia”. Brak wzmianki → null.
 */
export function dateFromText(text: string, now: string): string | null {
  const t = normalize(text);
  const today = localDate(now);
  if (/\bpojutrze\b/.test(t)) return addDays(today, 2);
  if (/\bjutro\b|\bjutrze/.test(t)) return addDays(today, 1);
  if (/\bdzis\b|\bdzisiaj\b/.test(t)) return today;
  const [y, mo] = today.split("-").map(Number) as [number, number];
  const dm = /\b(\d{1,2})\.(\d{1,2})\b(?!:)/.exec(t) ?? null;
  const dmonth = /\b(\d{1,2})\s+([a-z]+)/g;
  let day: number | null = null;
  let month: number | null = null;
  if (dm && Number(dm[2]) >= 1 && Number(dm[2]) <= 12 && !/\bo\s+$/.test(t.slice(0, dm.index))) {
    day = Number(dm[1]);
    month = Number(dm[2]);
  } else {
    for (const m of t.matchAll(dmonth)) {
      const idx = MONTHS.findIndex((p) => m[2]!.startsWith(p));
      if (idx >= 0) {
        day = Number(m[1]);
        month = idx + 1;
        break;
      }
    }
  }
  if (day && month && day <= 31) {
    let year = y;
    if (month < mo || (month === mo && day < Number(today.slice(8, 10)))) year += 1;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const wd = WEEKDAYS.find(([re]) => re.test(t))?.[1];
  if (wd) {
    const cur = isoDayOfWeek(today);
    let delta = (wd - cur + 7) % 7;
    if (delta === 0) {
      // ten sam dzień tygodnia: dziś, jeśli podana godzina jeszcze nie minęła; inaczej za tydzień
      const tm = timesFromText(text)[0];
      delta = tm && tm > localTime(now) ? 0 : 7;
    }
    return addDays(today, delta);
  }
  return null;
}
