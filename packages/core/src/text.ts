const PL_MAP: Record<string, string> = {
  ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
};

/** Małe litery bez polskich znaków (bez String.normalize — działa też w Hermesie). */
export function normalizePl(s: string): string {
  return s.toLowerCase().replace(/[ąćęłńóśźż]/g, (c) => PL_MAP[c] ?? c);
}

/** Tokeny ≥ 3 znaki, znormalizowane. */
export function tokenize(s: string): string[] {
  return normalizePl(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

/** Polska odmiana po liczebniku: plPlural(4, "wizyta", "wizyty", "wizyt") → "4 wizyty". */
export function plPlural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  const word = n === 1 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
  return `${n} ${word}`;
}
