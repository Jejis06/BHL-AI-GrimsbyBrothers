import { parseGuidelinesMarkdown, rankGuidelines, type GuidelineChunk } from "../tools/guidelines";
import { GUIDELINE_FILES } from "./guidelines.generated";

export * from "./bm25";
export { GUIDELINE_FILES } from "./guidelines.generated";

/** Wytyczne komunikacji z data/guidelines (wbudowane w core), podzielone na sekcje = jednostki cytowania. */
export const DEFAULT_GUIDELINES: readonly GuidelineChunk[] = GUIDELINE_FILES.flatMap((f) => parseGuidelinesMarkdown(f.file, f.markdown));

/** search_guidelines(query) → fragmenty z {file, section}. */
export function searchGuidelinesText(query: string, limit = 3, chunks: readonly GuidelineChunk[] = DEFAULT_GUIDELINES): GuidelineChunk[] {
  return rankGuidelines(chunks, query, limit);
}
