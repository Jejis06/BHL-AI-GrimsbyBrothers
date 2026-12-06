import { honorific, type Profile } from "@kotwica/core";

/** Pomocnicze teksty o osobach (tylko z profilu). */

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Pierwszy kontakt = główny opiekun (kolejność dzwonienia z profilu). */
export function caregiverOf(p: Profile): { name: string; firstName: string; role: string } | null {
  const c = p.contacts[0];
  if (!c) return null;
  const female = /a$/i.test(c.relation) || /a$/i.test(c.name.split(" ")[0] ?? "");
  return { name: c.name, firstName: c.name.split(" ")[0] ?? c.name, role: `${female ? "Opiekunka" : "Opiekun"} · ${c.relation}` };
}

/** Wołacz do powitania („Anno”, „Ewo”); dla innych imion zostaje mianownik. */
export const vocative = (first: string) => (/[^i]a$/i.test(first) ? `${first.slice(0, -1)}o` : first);

export function ageOf(p: Profile, nowIso = new Date().toISOString()): number | null {
  const b = p.identity.birthDate;
  if (!b) return null;
  const [y, m, d] = b.split("-").map(Number) as [number, number, number];
  const [ny, nm, nd] = nowIso.slice(0, 10).split("-").map(Number) as [number, number, number];
  return ny - y - (nm < m || (nm === m && nd < d) ? 1 : 0);
}

const yearsWord = (n: number) => {
  const d = n % 10;
  const dd = n % 100;
  return n === 1 ? "rok" : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? "lata" : "lat";
};

export function patientLine(p: Profile): string {
  const role = honorific(p) === "Pani" ? "Mama" : "Tata";
  const age = ageOf(p);
  const home = p.places.find((x) => x.kind === "home");
  const where = home?.address ? `${home.address.split(",")[0]!.replace(/\s+\d.*$/, "")}, ${home.address.split(" ").pop()}` : null;
  return [role, age !== null ? `${age} ${yearsWord(age)}` : null, where].filter(Boolean).join(" · ");
}

const MONTHS = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
const DAYS = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const DAYS_FROM = ["z niedzieli", "z poniedziałku", "z wtorku", "ze środy", "z czwartku", "z piątku", "z soboty"];
const DAYS_PLURAL = ["Niedziele", "Poniedziałki", "Wtorki", "Środy", "Czwartki", "Piątki", "Soboty"];

/** Data z ISO bez przeliczania strefy (czas lokalny jest już w napisie). */
const parts = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number) as [number, number, number];
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay(), hm: iso.slice(11, 16) };
};

export const dayMonth = (iso: string) => {
  const p = parts(iso);
  return `${p.d} ${MONTHS[p.m - 1]}`;
};
export const longDate = (iso: string) => {
  const p = parts(iso);
  return `${DAYS[p.dow]![0]!.toUpperCase()}${DAYS[p.dow]!.slice(1)}, ${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
};
export const fromDay = (iso: string) => {
  const p = parts(iso);
  return `${DAYS_FROM[p.dow]}, ${p.d} ${MONTHS[p.m - 1]}, ${p.hm}`;
};
export const dayName = (iso: string) => DAYS[parts(iso).dow]!;
export const weekdayPlural = (dow: number) => DAYS_PLURAL[dow]!;
export const weekdayOf = (iso: string) => parts(iso).dow;
export const timeOf = (iso: string) => parts(iso).hm;
