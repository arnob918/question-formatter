import type { RawItem } from "./rows";

/**
 * The slice of the pdf.js document API this module needs. Declared structurally
 * so the same extraction runs against the browser build and the Node legacy
 * build (used by scripts/verify-parse.mjs) without importing either.
 */
export interface PdfTextSource {
  numPages: number;
  getPage(n: number): Promise<{
    getTextContent(): Promise<{ items: Array<Record<string, unknown>> }>;
  }>;
}

/** Positioned text runs for every page, in page order. */
export async function extractPages(doc: PdfTextSource): Promise<RawItem[][]> {
  const pages: RawItem[][] = [];

  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const items: RawItem[] = [];

    for (const raw of content.items) {
      // Structural (marked-content) entries have no `str`; skip them.
      const str = raw.str;
      if (typeof str !== "string") continue;
      const transform = raw.transform;
      if (!Array.isArray(transform) || transform.length < 6) continue;
      const width = typeof raw.width === "number" ? raw.width : 0;
      // transform[3] is the vertical scale, i.e. the rendered font size; it is
      // what distinguishes a heading from body text.
      const size = Math.abs(Number(transform[3])) || (typeof raw.height === "number" ? raw.height : 0);
      items.push({ str, x: Number(transform[4]), y: Number(transform[5]), width, size });
    }

    pages.push(items);
  }

  return pages;
}
