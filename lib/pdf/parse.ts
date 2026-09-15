"use client";

import type { ImageBlock, Paper } from "../types";
import { classify, type PageFeatures } from "./classify";
import { extractPages } from "./extract";
import { extractFigures, type Figure } from "./images";
import { buildRows, type Row } from "./rows";
import { segment } from "./segment";

type PdfjsModule = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfjsModule> | null = null;

/**
 * Load pdf.js once and point it at the worker copied into /public by
 * scripts/copy-pdf-worker.mjs. Bundling the worker through the app graph is
 * fragile across bundlers; a plain static asset is not.
 */
export function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return mod;
    });
  }
  return pdfjsPromise;
}

export class ParseError extends Error {}

/**
 * True when the bytes carry a PDF header.
 *
 * The signature is what identifies an upload, not its name or MIME type: a
 * picker backed by a cloud provider commonly reports an empty `type` and may
 * hand over a name with no extension. The spec allows the header within the
 * first 1024 bytes rather than strictly at offset 0.
 */
function hasPdfSignature(head: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(head).includes("%PDF-");
}

/** Pages beyond this are classified but never scanned for figures. */
const MAX_FIGURE_PAGES = 40;
let paperSeq = 0;

/** Parse one uploaded PDF into a structured paper. */
export async function parsePdf(file: File): Promise<Paper> {
  // Sniff the header before reading the whole file, so picking something large
  // and unsuitable costs almost nothing.
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  if (!hasPdfSignature(head)) {
    throw new ParseError(
      `"${file.name || "The chosen file"}" is not a PDF${file.size === 0 ? " (it came through empty)" : ""}.`,
    );
  }

  const pdfjs = await loadPdfjs();
  const source = new Uint8Array(await file.arrayBuffer());

  // pdf.js takes ownership of the buffer it is given, so it gets a copy and the
  // original survives for N-up page embedding.
  const task = pdfjs.getDocument({ data: source.slice() });

  let doc;
  try {
    doc = await task.promise;
  } catch (cause) {
    void task.destroy();
    throw new ParseError(`"${file.name}" could not be opened as a PDF.`, { cause });
  }

  try {
    const pages = await extractPages(doc);
    const pageWidths = await readPageWidths(doc);

    // A first pass without figures establishes the conventions and the page
    // classification; only then is it known which pages are worth scanning.
    const plainRows = buildRows(pages, { pageWidths });
    const firstPass = segment(plainRows);

    const features = buildFeatures(plainRows, firstPass.profile?.question?.re ?? null, doc.numPages);
    const runs = classify(features);

    const figures = await collectFigures(doc, plainRows, runs);
    const rows = figures.length > 0 ? spliceFigures(plainRows, figures) : plainRows;
    const result = figures.length > 0 ? segment(rows) : firstPass;

    if (result.questions.length === 0 && result.prose.length === 0 && !runs.some((r) => r.mode === "tile")) {
      throw new ParseError(`Nothing could be read from "${file.name}".`);
    }

    paperSeq += 1;
    return {
      id: `paper-${paperSeq}`,
      name: file.name.replace(/\.pdf$/i, "") || "Untitled",
      header: result.header,
      questions: result.questions,
      prose: result.prose,
      runs,
      sourcePageCount: doc.numPages,
      source,
    };
  } finally {
    void task.destroy();
  }
}

async function readPageWidths(doc: { numPages: number; getPage(n: number): Promise<unknown> }) {
  const widths: number[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = (await doc.getPage(n)) as { getViewport(p: { scale: number }): { width: number } };
    widths.push(page.getViewport({ scale: 1 }).width);
  }
  return widths;
}

/**
 * Per-page features for classification, measured over rows rather than raw runs
 * so that a running header or footer counts for nothing. A page carrying one
 * spilled-over answer plus a printed footer has a hundred characters of runs
 * and fifteen characters of content, and it is the fifteen that say what the
 * page is.
 */
function buildFeatures(rows: Row[], questionRe: RegExp | null, pageCount: number): PageFeatures[] {
  const features: PageFeatures[] = [];

  for (let page = 1; page <= pageCount; page++) {
    const content = rows.filter((r) => r.page === page && !r.furniture);
    const sizes = content.map((r) => r.size).filter((v) => v > 0).sort((a, b) => a - b);
    features.push({
      page,
      textChars: content.reduce((sum, r) => sum + r.text.length, 0),
      questionMarkers: questionRe ? content.filter((r) => questionRe.test(r.text)).length : 0,
      medianTextSize: sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 0,
    });
  }

  return features;
}

/** Scan only the pages whose output will actually contain text. */
async function collectFigures(
  doc: { getPage(n: number): Promise<unknown> },
  rows: Row[],
  runs: Array<{ from: number; to: number; mode: string }>,
): Promise<Figure[]> {
  const wanted: number[] = [];
  for (const run of runs) {
    if (run.mode !== "questions" && run.mode !== "prose") continue;
    for (let p = run.from; p <= run.to && wanted.length < MAX_FIGURE_PAGES; p++) wanted.push(p);
  }
  if (wanted.length === 0) return [];

  const figures: Figure[] = [];
  for (const pageNumber of wanted) {
    const lines = rows
      .filter((r) => r.page === pageNumber && r.text !== "")
      .map((r) => ({ y: r.y, size: r.size || 10 }));
    try {
      const page = (await doc.getPage(pageNumber)) as Parameters<typeof extractFigures>[0];
      figures.push(...(await extractFigures(page, pageNumber, lines)));
    } catch {
      // A page whose figures cannot be rendered simply contributes none.
    }
  }
  return figures;
}

/**
 * Insert figures into the row stream at their reading position, so segmentation
 * attaches each to the element that was open where the figure appeared.
 */
function spliceFigures(rows: Row[], figures: Figure[]): Row[] {
  const byPage = new Map<number, Figure[]>();
  for (const figure of figures) {
    const list = byPage.get(figure.page) ?? [];
    list.push(figure);
    byPage.set(figure.page, list);
  }

  const out: Row[] = [];
  let index = 0;

  while (index < rows.length) {
    const row = rows[index];
    const pending = byPage.get(row.page);

    // Figures that precede all text on this page.
    if (pending && (index === 0 || rows[index - 1].page !== row.page)) {
      for (const figure of pending.filter((f) => f.afterY === Number.POSITIVE_INFINITY)) {
        out.push(imageRow(row.page, row.y + 1, figure.block));
      }
    }

    out.push(row);

    if (pending) {
      for (const figure of pending) {
        if (figure.afterY === Number.POSITIVE_INFINITY) continue;
        if (Math.abs(figure.afterY - row.y) < 0.01) {
          out.push(imageRow(row.page, row.y - 0.5, figure.block));
        }
      }
    }
    index += 1;
  }

  return out;
}

function imageRow(page: number, y: number, image: ImageBlock): Row {
  return { page, y, x: 0, text: "", size: 0, image };
}
