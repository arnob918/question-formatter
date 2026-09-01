import { jsPDF } from "jspdf";
import {
  MARGINS,
  PAGE_SIZES,
  filteredQuestions,
  type LoadedPaper,
  type Settings,
} from "../settings";
import type { Question } from "../types";
import { TextMeasurer, wrapText, type FontSpec } from "./measure";

/** One drawable text line, already wrapped to its column. */
interface Line {
  text: string;
  /** x offset from the column's left edge. */
  indent: number;
  bold: boolean;
  size: number;
  /** Right-aligned at the column's right edge, on this line only. */
  marker?: string;
  /** Vertical advance after drawing this line. */
  height: number;
}

/** A unit the flow tries to keep intact: one question, or one paper heading. */
interface Block {
  lines: Line[];
  height: number;
  ruleAfter: boolean;
  gapAfter: number;
}

export interface LayoutResult {
  doc: jsPDF;
  pageCount: number;
  questionCount: number;
}

export interface LayoutOptions {
  /**
   * Compute pagination without emitting any content. Drawing is by far the
   * most expensive part of a pass, and autofit only needs the page count.
   * The returned document is not usable for output.
   */
  measureOnly?: boolean;
}

const HAIRLINE = 0.3;

export function layout(
  papers: LoadedPaper[],
  settings: Settings,
  options: LayoutOptions = {},
): LayoutResult {
  const measureOnly = options.measureOnly === true;
  const size = PAGE_SIZES[settings.paper];
  const doc = new jsPDF({ unit: "pt", format: [size.width, size.height], compress: true });
  const measurer = new TextMeasurer(doc);

  const margin = MARGINS[settings.margin];
  const columns = Math.max(1, Math.min(5, Math.round(settings.columns)));
  const gutter = Math.max(9, settings.fontSize * 1.7);
  const colWidth = (size.width - 2 * margin - (columns - 1) * gutter) / columns;
  const lineHeight = settings.fontSize * settings.lineSpacing;
  const contentBottom = size.height - margin;

  // --- Measurement phase ----------------------------------------------------
  // All measuring happens before any drawing, because measuring changes the
  // document's current font.

  const mastheadLines = buildMasthead(measurer, papers, settings, size.width - 2 * margin);
  const mastheadHeight = mastheadLines.reduce((sum, l) => sum + l.height, 0);
  const firstPageTop = margin + (mastheadHeight > 0 ? mastheadHeight + lineHeight * 0.6 : 0);

  const blocks: Block[] = [];
  let questionCount = 0;
  let runningNumber = 0;

  for (const paper of papers) {
    const questions = filteredQuestions(paper);
    if (questions.length === 0) continue;

    if (settings.showPaperHeadings && papers.length > 1) {
      blocks.push(buildPaperHeading(measurer, paper.name, settings, colWidth, lineHeight));
    }

    for (const question of questions) {
      runningNumber += 1;
      questionCount += 1;
      const label = settings.continuousNumbering ? runningNumber : question.number;
      blocks.push(buildQuestion(measurer, question, label, settings, colWidth, lineHeight));
    }
  }

  if (blocks.length === 0) {
    return { doc, pageCount: 1, questionCount: 0 };
  }

  // --- Drawing phase --------------------------------------------------------

  let currentFont = "";
  const applyFont = (bold: boolean, pt: number) => {
    const key = `${settings.fontFamily}${bold ? "b" : "n"}${pt}`;
    if (key === currentFont) return;
    currentFont = key;
    doc.setFont(settings.fontFamily, bold ? "bold" : "normal");
    doc.setFontSize(pt);
  };

  let page = 1;
  let column = 0;
  const topOf = (p: number) => (p === 1 ? firstPageTop : margin);
  let y = topOf(page);

  const columnX = () => margin + column * (colWidth + gutter);
  const advanceColumn = () => {
    column += 1;
    if (column >= columns) {
      if (!measureOnly) doc.addPage([size.width, size.height]);
      page += 1;
      column = 0;
    }
    y = topOf(page);
  };
  const spaceLeft = () => contentBottom - y;

  if (!measureOnly && mastheadLines.length > 0) {
    let mastheadY = margin;
    for (const line of mastheadLines) {
      applyFont(line.bold, line.size);
      mastheadY += line.size;
      doc.text(line.text, size.width / 2, mastheadY, { align: "center" });
      mastheadY += line.height - line.size;
    }
  }

  for (const block of blocks) {
    const columnHeight = contentBottom - topOf(page);

    if (block.height > spaceLeft()) {
      const keepable = settings.keepTogether && block.height <= columnHeight;
      // Never strand a lone opening line at the foot of a column.
      const orphaned = linesThatFit(block, spaceLeft()) < Math.min(2, block.lines.length);
      if (keepable || orphaned) advanceColumn();
    }

    for (const line of block.lines) {
      if (line.height > spaceLeft()) advanceColumn();
      y += line.size;
      if (!measureOnly) {
        applyFont(line.bold, line.size);
        doc.text(line.text, columnX() + line.indent, y);
        if (line.marker) doc.text(line.marker, columnX() + colWidth, y, { align: "right" });
      }
      y += line.height - line.size;
    }

    if (!measureOnly && block.ruleAfter && spaceLeft() > block.gapAfter) {
      const ruleY = y + block.gapAfter / 2;
      doc.setLineWidth(HAIRLINE);
      doc.setDrawColor(180);
      doc.line(columnX(), ruleY, columnX() + colWidth, ruleY);
    }
    y += block.gapAfter;
  }

  return { doc, pageCount: page, questionCount };
}

function linesThatFit(block: Block, available: number): number {
  let used = 0;
  let count = 0;
  for (const line of block.lines) {
    if (used + line.height > available) break;
    used += line.height;
    count += 1;
  }
  return count;
}

function buildMasthead(
  measurer: TextMeasurer,
  papers: LoadedPaper[],
  settings: Settings,
  width: number,
): Line[] {
  const lines: Line[] = [];

  const push = (text: string, bold: boolean, pt: number) => {
    const font: FontSpec = { family: settings.fontFamily, bold, size: pt };
    for (const wrapped of wrapText(measurer, text, font, width, width)) {
      lines.push({ text: wrapped, indent: 0, bold, size: pt, height: pt * settings.lineSpacing });
    }
  };

  const title = settings.customTitle.trim();
  if (title) push(title, true, Math.min(settings.fontSize * 1.7, 16));

  // Detected fields come from the first paper; when several papers are merged
  // their individual identity moves to the inline per-paper headings.
  const header = papers[0]?.header;
  if (header) {
    if (settings.showCentre) for (const l of header.centre) push(l, true, settings.fontSize * 1.15);
    if (settings.showExam && header.exam) push(`Exam: ${header.exam}`, false, settings.fontSize);
    if (settings.showCourse && header.course) push(`Course: ${header.course}`, false, settings.fontSize);
    if (settings.showBatch && header.batch) push(`Batch: ${header.batch}`, false, settings.fontSize);
    if (settings.showYear && header.year) push(`Year: ${header.year}`, false, settings.fontSize);
  }

  return lines;
}

function buildPaperHeading(
  measurer: TextMeasurer,
  name: string,
  settings: Settings,
  colWidth: number,
  lineHeight: number,
): Block {
  const pt = settings.fontSize * 1.1;
  const font: FontSpec = { family: settings.fontFamily, bold: true, size: pt };
  const lines: Line[] = wrapText(measurer, name, font, colWidth, colWidth).map((text) => ({
    text,
    indent: 0,
    bold: true,
    size: pt,
    height: pt * settings.lineSpacing,
  }));
  const height = lines.reduce((s, l) => s + l.height, 0);
  return { lines, height, ruleAfter: true, gapAfter: lineHeight * 0.7 };
}

function buildQuestion(
  measurer: TextMeasurer,
  question: Question,
  label: number,
  settings: Settings,
  colWidth: number,
  lineHeight: number,
): Block {
  const pt = settings.fontSize;
  const bold: FontSpec = { family: settings.fontFamily, bold: true, size: pt };
  const plain: FontSpec = { family: settings.fontFamily, bold: false, size: pt };
  const lines: Line[] = [];

  // Stem, in bold, with a hanging indent under the question number.
  const numberPrefix = `${label}. `;
  const hang = measurer.width(numberPrefix, bold);
  const stemLines = wrapText(measurer, `${numberPrefix}${question.stem}`, bold, colWidth, colWidth - hang);
  stemLines.forEach((text, i) => {
    lines.push({
      text,
      indent: i === 0 ? 0 : hang,
      bold: true,
      size: pt,
      height: pt * settings.lineSpacing,
    });
  });

  if (settings.optionLayout === "runon") {
    // Options flow as one paragraph. Markers sit inline because a right-aligned
    // marker has no line of its own once options share lines.
    const parts = question.options.map((o) => `${o.letter}) ${o.text}${o.tf ? ` ${o.tf}` : ""}`);
    let text = parts.join("  ·  ");
    if (question.mcqAnswer) text += `  [Ans: ${question.mcqAnswer}]`;

    for (const wrapped of wrapText(measurer, text, plain, colWidth, colWidth)) {
      lines.push({ text: wrapped, indent: 0, bold: false, size: pt, height: pt * settings.lineSpacing });
    }
  } else {
    // One option per line. The marker column is reserved on every line of an
    // option so a long final line can never collide with its T/F, and so the
    // markers align down the column as they do in the source.
    const hasMarkers = question.options.some((o) => o.tf);
    const reserve = hasMarkers ? measurer.width("W", plain) + 4 : 0;
    const optionHang = measurer.width("a) ", plain);

    for (const option of question.options) {
      const wrapped = wrapText(
        measurer,
        `${option.letter}) ${option.text}`,
        plain,
        colWidth - reserve,
        colWidth - reserve - optionHang,
      );
      wrapped.forEach((text, i) => {
        lines.push({
          text,
          indent: i === 0 ? 0 : optionHang,
          bold: false,
          size: pt,
          height: pt * settings.lineSpacing,
          marker: i === wrapped.length - 1 ? option.tf : undefined,
        });
      });
    }

    if (question.mcqAnswer) {
      lines.push({
        text: `Ans: ${question.mcqAnswer}`,
        indent: 0,
        bold: true,
        size: pt,
        height: pt * settings.lineSpacing,
      });
    }
  }

  const height = lines.reduce((s, l) => s + l.height, 0);
  return { lines, height, ruleAfter: settings.dividers, gapAfter: lineHeight * 0.55 };
}
