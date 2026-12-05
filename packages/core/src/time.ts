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
