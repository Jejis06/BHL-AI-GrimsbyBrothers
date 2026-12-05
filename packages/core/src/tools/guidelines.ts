import { Bm25Index } from "../rag/bm25";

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
    // sekcja „Źródła” to bibliografia, nie treść do RAG
    if (text && !/^(źródła|zrodla|sources)$/i.test(section)) chunks.push({ file, section, text });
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

const indexCache = new WeakMap<readonly GuidelineChunk[], Bm25Index<GuidelineChunk>>();

/** Wyszukiwanie BM25 we fragmentach wytycznych (nagłówek sekcji liczony podwójnie). Indeks cache'owany per tablica. */
export function rankGuidelines(chunks: readonly GuidelineChunk[], query: string, limit = 3): GuidelineChunk[] {
  let index = indexCache.get(chunks);
  if (!index) {
    index = new Bm25Index(chunks, (c) => `${c.section} ${c.section} ${c.text}`);
    indexCache.set(chunks, index);
  }
  return index.search(query, limit).map((x) => x.item);
}
