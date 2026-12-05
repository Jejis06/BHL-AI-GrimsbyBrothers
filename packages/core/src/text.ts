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
