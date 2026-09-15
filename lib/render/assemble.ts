import { PDFDocument } from "pdf-lib";
import {
  filteredProse,
  filteredQuestions,
  sectionHeading,
  type LoadedPaper,
  type Settings,
} from "../settings";
import type { Run } from "../types";
import { layoutSections, type TextSection } from "./layout";
import { tile } from "./tile";

export interface AssembleResult {
  bytes: Uint8Array;
  pageCount: number;
  questionCount: number;
  /** What the document is made of, for the UI to explain the result. */
  parts: Array<{ kind: "text" | "tile"; pages: number }>;
}

/**
 * Build the output document from each paper's runs.
 *
 * Text runs go through the jsPDF layout engine and tile runs through pdf-lib,
 * then the chunks are concatenated in order. Splitting it this way is what lets
 * N-up tiling exist without rewriting the layout engine that already works.
 *
 * Every chunk is its own PDF, so a chunk boundary is always a page boundary.
 * That is why `continuousFlow` is a question about chunking rather than about
 * layout: sections gathered into one chunk run on from one another, and the
 * layout engine puts a heading between them. A tile run always ends a chunk
 * regardless, because pdf-lib output cannot share a page with jsPDF output.
 */
export async function assemble(
  papers: LoadedPaper[],
  settings: Settings,
): Promise<AssembleResult> {
  const chunks: Array<{ kind: "text" | "tile"; bytes: Uint8Array; pages: number }> = [];
  let questionCount = 0;

  let pending: TextSection[] = [];
  // The masthead belongs to whichever paper opens the chunk.
  let pendingSource: LoadedPaper | undefined;

  const flush = () => {
    if (pending.length === 0) return;
    const result = layoutSections(pending, settings, {}, pendingSource);
    chunks.push({
      kind: "text",
      bytes: new Uint8Array(result.doc.output("arraybuffer") as ArrayBuffer),
      pages: result.pageCount,
    });
    pending = [];
    pendingSource = undefined;
  };

  for (const paper of papers) {
    const groups = groupRuns(paper);

    for (const group of groups) {
      if (group.mode === "tile") {
        flush();
        const bytes = await tile(
          group.runs.map((r) => ({ source: paper.source, from: r.from, to: r.to })),
          settings,
        );
        chunks.push({ kind: "tile", bytes, pages: await pageCountOf(bytes) });
        continue;
      }

      const pages = new Set<number>();
      for (const run of group.runs) for (let p = run.from; p <= run.to; p++) pages.add(p);

      const questions = filteredQuestions(paper).filter((q) => pages.has(q.page));
      const prose = filteredProse(paper).filter((b) => pages.has(b.page));
      if (questions.length === 0 && prose.length === 0) continue;

      questionCount += questions.length;
      pending.push({
        heading: sectionHeading(paper, settings, papers.length),
        questions,
        prose,
      });
      pendingSource ??= paper;

      if (!settings.continuousFlow) flush();
    }
  }

  flush();

  if (chunks.length === 0) {
    const empty = await PDFDocument.create();
    empty.addPage();
    return { bytes: await empty.save(), pageCount: 1, questionCount: 0, parts: [] };
  }

  if (chunks.length === 1) {
    return {
      bytes: chunks[0].bytes,
      pageCount: chunks[0].pages,
      questionCount,
      parts: chunks.map((c) => ({ kind: c.kind, pages: c.pages })),
    };
  }

  const out = await PDFDocument.create();
  for (const chunk of chunks) {
    const src = await PDFDocument.load(chunk.bytes, { ignoreEncryption: true });
    const copied = await out.copyPages(src, src.getPageIndices());
    for (const page of copied) out.addPage(page);
  }

  return {
    bytes: await out.save(),
    pageCount: out.getPageCount(),
    questionCount,
    parts: chunks.map((c) => ({ kind: c.kind, pages: c.pages })),
  };
}

/**
 * Merge each paper's runs into consecutive groups of the same output kind.
 *
 * Adjacent `questions` and `prose` runs are laid out together so a document
 * that alternates between them does not start a fresh page at every switch.
 */
function groupRuns(paper: LoadedPaper): Array<{ mode: "text" | "tile"; runs: Run[] }> {
  const runs = paper.runs.length > 0 ? paper.runs : [
    { from: 1, to: paper.sourcePageCount, mode: "questions" as const, detected: "questions" as const },
  ];

  const groups: Array<{ mode: "text" | "tile"; runs: Run[] }> = [];
  for (const run of runs) {
    if (run.mode === "skip") continue;
    const mode = run.mode === "tile" ? "tile" : "text";
    const last = groups[groups.length - 1];
    if (last && last.mode === mode) last.runs.push(run);
    else groups.push({ mode, runs: [run] });
  }
  return groups;
}

async function pageCountOf(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return doc.getPageCount();
}
