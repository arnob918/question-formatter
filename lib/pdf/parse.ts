"use client";

import type { Paper } from "../types";
import { extractPages } from "./extract";
import { buildRows } from "./rows";
import { makePaper, segment } from "./segment";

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

/** Parse one uploaded PDF into a structured paper. */
export async function parsePdf(file: File): Promise<Paper> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());

  // getDocument returns the loading task; `destroy()` lives there, not on the
  // document proxy, and releases the worker for this file.
  const task = pdfjs.getDocument({ data });

  let doc;
  try {
    doc = await task.promise;
  } catch (cause) {
    void task.destroy();
    throw new ParseError(`"${file.name}" could not be opened as a PDF.`, { cause });
  }

  try {
    const pages = await extractPages(doc);
    const result = segment(buildRows(pages));

    if (result.questions.length === 0) {
      throw new ParseError(
        `No questions found in "${file.name}". This tool expects the "(1 of 50 )" question format.`,
      );
    }

    return makePaper(file.name.replace(/\.pdf$/i, ""), result, doc.numPages);
  } finally {
    void task.destroy();
  }
}
