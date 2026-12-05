import { tokenize } from "../text";

/** Fragment wytycznych komunikacji (data/guidelines/*.md), jednostka RAG. */
export interface GuidelineChunk {
  /** Nazwa pliku, np. "komunikacja.md". */
  file: string;
  /** Tytuł sekcji (nagłówek markdown). */
  section: string;
  text: string;
}

/** Dzieli markdown na sekcje po nagłówkach. */
export function parseGuidelinesMarkdown(file: string, markdown: string): GuidelineChunk[] {
  const chunks: GuidelineChunk[] = [];
  let section = "(wstęp)";
  let buf: string[] = [];
  const flush = () => {
    const text = buf.join("\n").trim();
    if (text) chunks.push({ file, section, text });
    buf = [];
  };
  for (const line of markdown.split(/\r?\n/)) {
    const m = /^#{1,6}\s+(.*)$/.exec(line);
    if (m) {
      flush();
      section = (m[1] ?? "").trim();
    } else {
      buf.push(line);
    }
  }
  flush();
  return chunks;
}

export function guidelineSource(c: GuidelineChunk): string {
  return `guidelines/${c.file}#${c.section}`;
}

/**
 * Proste wyszukiwanie słów kluczowych (MVP wg SPEC §7).
 * TODO(B3): BM25 + lepsza tokenizacja/stemming PL.
 */
export function rankGuidelines(chunks: readonly GuidelineChunk[], query: string, limit = 3): GuidelineChunk[] {
  const q = tokenize(query);
  if (q.length === 0) return [];
  return chunks
    .map((c) => {
      const hay = tokenize(`${c.section} ${c.text}`);
      let score = 0;
      for (const t of q) for (const h of hay) if (h.startsWith(t) || t.startsWith(h)) score += h === t ? 2 : 1;
      return { c, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.c);
}
