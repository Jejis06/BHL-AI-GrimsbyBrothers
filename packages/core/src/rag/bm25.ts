import { tokenize } from "../text";

/** Częste polskie słowa bez znaczenia dla wyszukiwania (po normalizacji, bez ogonków). */
export const STOPWORDS_PL = new Set(
  "ale bez byc ani albo czy dla gdy jak jako jest jego jej juz lub mnie moze nad nie niz od oraz pan pani po pod przez przy sie ten tez tak tam tego to tylko wiec wszystko kiedy ktory ktora ktore co ona one oni ono nasz moj twoj swoj jestem jestes".split(
    " ",
  ),
);

/** Prosty stemmer PL: obcięcie do 6 znaków (polska fleksja zmienia głównie końcówki). */
export function stemPl(token: string): string {
  return token.length > 6 ? token.slice(0, 6) : token;
}

/** Tokeny do wyszukiwania: znormalizowane, bez stopwords, ze stemmingiem. */
export function searchTokens(text: string): string[] {
  return tokenize(text)
    .filter((t) => !STOPWORDS_PL.has(t))
    .map(stemPl);
}

export interface Bm25Options {
  k1?: number;
  b?: number;
}

/** Indeks BM25 (czysty TS, bez zależności natywnych). */
export class Bm25Index<T> {
  private readonly docs: { item: T; tf: Map<string, number>; len: number }[];
  private readonly df = new Map<string, number>();
  private readonly avgLen: number;
  private readonly k1: number;
  private readonly b: number;

  constructor(items: readonly T[], text: (item: T) => string, opts: Bm25Options = {}) {
    this.k1 = opts.k1 ?? 1.2;
    this.b = opts.b ?? 0.75;
    this.docs = items.map((item) => {
      const tokens = searchTokens(text(item));
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      return { item, tf, len: tokens.length };
    });
    this.avgLen = this.docs.reduce((n, d) => n + d.len, 0) / Math.max(1, this.docs.length);
  }

  get size(): number {
    return this.docs.length;
  }

  search(query: string, limit = 3): { item: T; score: number }[] {
    const q = [...new Set(searchTokens(query))];
    if (q.length === 0) return [];
    const N = this.docs.length;
    return this.docs
      .map((d) => {
        let score = 0;
        for (const t of q) {
          const f = d.tf.get(t);
          if (!f) continue;
          const df = this.df.get(t) ?? 0;
          const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
          score += (idf * (f * (this.k1 + 1))) / (f + this.k1 * (1 - this.b + (this.b * d.len) / (this.avgLen || 1)));
        }
        return { item: d.item, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}
