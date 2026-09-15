import { jsPDF } from "jspdf";
import {
  MARGINS,
  PAGE_SIZES,
  clampColumns,
  filteredProse,
  filteredQuestions,
  sectionHeading,
  type LoadedPaper,
  type Settings,
} from "../settings";
import type { ImageBlock, ProseBlock, Question } from "../types";
import { TextMeasurer, wrapText, type FontSpec } from "./measure";

/** One drawable line: either text, or a figure occupying the column width. */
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
  /** When present this line is a figure rather than text. */
  image?: ImageBlock;
  drawWidth?: number;
  drawHeight?: number;
}

/** A unit the flow tries to keep intact: a question, a paragraph, a heading. */
interface Block {
  lines: Line[];
  height: number;
  ruleAfter: boolean;
  gapAfter: number;
  /** Start a fresh page here, unless nothing has been drawn yet. */
  breakBefore?: boolean;
  /** Leading space, dropped when the block lands at the top of a column. */
  gapBefore?: number;
  /** Needs room for what follows it, so a heading is never left stranded. */
  keepWithNext?: boolean;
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

/** One paper's worth of re-flowable content. */
export interface TextSection {
  heading?: string;
  questions: Question[];
  prose: ProseBlock[];
}

const HAIRLINE = 0.3;

/**
 * Build sections from the papers' runs, then lay them out.
 *
 * Kept as the entry point taking papers so callers and the verification suites
 * are unaffected by sections existing.
 */
export function layout(
  papers: LoadedPaper[],
  settings: Settings,
  options: LayoutOptions = {},
): LayoutResult {
  const sections: TextSection[] = papers.map((paper) => ({
    heading: sectionHeading(paper, settings, papers.length),
    questions: filteredQuestions(paper),
    prose: filteredProse(paper),
  }));
  return layoutSections(sections, settings, options, papers[0]);
}

export function layoutSections(
  sections: TextSection[],
  settings: Settings,
  options: LayoutOptions = {},
  headerSource?: LoadedPaper,
): LayoutResult {
  const measureOnly = options.measureOnly === true;
  const size = PAGE_SIZES[settings.paper];
  const doc = new jsPDF({ unit: "pt", format: [size.width, size.height], compress: true });
  const measurer = new TextMeasurer(doc);

  const margin = MARGINS[settings.margin];
  const columns = clampColumns(settings.columns);
  const gutter = Math.max(9, settings.fontSize * 1.7);
  const colWidth = (size.width - 2 * margin - (columns - 1) * gutter) / columns;
  const lineHeight = settings.fontSize * settings.lineSpacing;
  const contentBottom = size.height - margin;
  // A figure may take at most this share of a column, so text can still follow
  // it rather than being pushed to the next column.
  const maxImageHeight = (size.height - 2 * margin) * 0.55;

  // --- Measurement phase ----------------------------------------------------
  // All measuring happens before any drawing, because measuring changes the
  // document's current font.

  const mastheadLines = buildMasthead(measurer, headerSource, settings, size.width - 2 * margin);
  const mastheadHeight = mastheadLines.reduce((sum, l) => sum + l.height, 0);
  const firstPageTop = margin + (mastheadHeight > 0 ? mastheadHeight + lineHeight * 0.6 : 0);

  const blocks: Block[] = [];
  let questionCount = 0;
  let runningNumber = 0;

  for (const section of sections) {
    if (section.questions.length === 0 && section.prose.length === 0) continue;

    // Where papers do not run on from one another, each starts its own page.
    // Marking it here rather than in the assembler is what lets autofit, which
    // measures through this function, predict the document it will get.
    const first = blocks.length;

    if (section.heading) {
      blocks.push(buildPaperHeading(measurer, section.heading, settings, colWidth, lineHeight));
    }

    for (const question of section.questions) {
      runningNumber += 1;
      questionCount += 1;
      const label = settings.continuousNumbering ? runningNumber : question.number;
      blocks.push(
        buildQuestion(measurer, question, label, settings, colWidth, lineHeight, maxImageHeight),
      );
    }

    for (const paragraph of section.prose) {
      blocks.push(buildProse(measurer, paragraph, settings, colWidth, lineHeight, maxImageHeight));
    }

    if (!settings.continuousFlow && first > 0 && blocks.length > first) {
      blocks[first].breakBefore = true;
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
  const advancePage = () => {
    if (!measureOnly) doc.addPage([size.width, size.height]);
    page += 1;
    column = 0;
    y = topOf(page);
  };
  const spaceLeft = () => contentBottom - y;
  const atColumnTop = () => y === topOf(page);
  /** Nothing drawn yet, so breaking here would only produce a blank page. */
  const atStart = () => page === 1 && column === 0 && atColumnTop();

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
    if (block.breakBefore && !atStart()) advancePage();
    // A gap is separation between two blocks, so it is worth nothing at the top
    // of a column; the break above has already provided all the separation there
    // is.
    if (block.gapBefore && !atColumnTop()) y += block.gapBefore;

    const columnHeight = contentBottom - topOf(page);
    // A heading needs what follows it, or it reads as a caption on the wrong
    // paper. Two lines is enough to show the reader where the new paper begins.
    const needed = block.height + (block.keepWithNext ? lineHeight * 2 : 0);

    if (needed > spaceLeft()) {
      const keepable = settings.keepTogether && block.height <= columnHeight;
      // Never strand a lone opening line at the foot of a column.
      const orphaned = linesThatFit(block, spaceLeft()) < Math.min(2, block.lines.length);
      if (keepable || orphaned || block.keepWithNext) advanceColumn();
    }

    for (const line of block.lines) {
      if (line.height > spaceLeft()) advanceColumn();

      if (line.image) {
        if (!measureOnly) {
          doc.addImage(
            line.image.dataUrl,
            "JPEG",
            columnX() + line.indent,
            y,
            line.drawWidth ?? colWidth,
            line.drawHeight ?? 0,
          );
        }
        y += line.height;
        continue;
      }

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

/**
 * Place a figure in a column.
 *
 * Two ceilings matter. A figure is never drawn larger than it was in the
 * source, because enlarging it only blurs it while consuming the page the whole
 * tool exists to save. And it is never allowed more than part of a column,
 * because a block taller than the space left strands everything below it.
 */
function imageLine(image: ImageBlock, colWidth: number, maxHeight: number, gap: number): Line {
  const aspect = image.height / Math.max(1, image.width);
  const naturalWidth = image.ptWidth > 0 ? image.ptWidth : colWidth;

  let drawWidth = Math.min(colWidth, naturalWidth);
  let drawHeight = drawWidth * aspect;
  if (drawHeight > maxHeight) {
    drawHeight = maxHeight;
    drawWidth = maxHeight / Math.max(0.0001, aspect);
  }

  return {
    text: "",
    // Centre a figure narrower than its column.
    indent: Math.max(0, (colWidth - drawWidth) / 2),
    bold: false,
    size: 0,
    height: drawHeight + gap,
    image,
    drawWidth,
    drawHeight,
  };
}

function buildMasthead(
  measurer: TextMeasurer,
  paper: LoadedPaper | undefined,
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

  const header = paper?.header;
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
  return {
    lines,
    height,
    ruleAfter: true,
    gapAfter: lineHeight * 0.7,
    // Only matters when papers run on from one another: the heading has to be
    // visibly attached to the paper it opens, not to the one it follows.
    gapBefore: lineHeight * 0.8,
    keepWithNext: true,
  };
}

function buildProse(
  measurer: TextMeasurer,
  paragraph: ProseBlock,
  settings: Settings,
  colWidth: number,
  lineHeight: number,
  maxImageHeight: number,
): Block {
  const isHeading = paragraph.kind === "heading";
  const pt = isHeading ? settings.fontSize * 1.12 : settings.fontSize;
  const font: FontSpec = { family: settings.fontFamily, bold: isHeading, size: pt };
  const lines: Line[] = [];

  if (paragraph.text) {
    for (const text of wrapText(measurer, paragraph.text, font, colWidth, colWidth)) {
      lines.push({
        text,
        indent: 0,
        bold: isHeading,
        size: pt,
        height: pt * settings.lineSpacing,
      });
    }
  }

  for (const image of paragraph.images ?? []) {
    lines.push(imageLine(image, colWidth, maxImageHeight, lineHeight * 0.3));
  }

  const height = lines.reduce((s, l) => s + l.height, 0);
  return {
    lines,
    height,
    // Prose is separated by space, not rules: a rule between every paragraph
    // would be noise rather than structure.
    ruleAfter: false,
    gapAfter: isHeading ? lineHeight * 0.35 : lineHeight * 0.5,
  };
}

function buildQuestion(
  measurer: TextMeasurer,
  question: Question,
  label: number,
  settings: Settings,
  colWidth: number,
  lineHeight: number,
  maxImageHeight: number,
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

    // A single-best-answer key rides the right edge of the last option line,
    // the same column the T/F markers use, rather than costing a whole line.
    // With T/F markers already in that column it falls back to its own line.
    const answer =
      question.mcqAnswer && !hasMarkers && question.options.length > 0
        ? `Ans: ${question.mcqAnswer}`
        : undefined;
    const answerReserve = answer ? measurer.width(answer, plain) + 6 : 0;

    question.options.forEach((option, index) => {
      const last = index === question.options.length - 1;
      const rightPad = last && answer ? answerReserve : reserve;
      const wrapped = wrapText(
        measurer,
        `${option.letter}) ${option.text}`,
        plain,
        colWidth - rightPad,
        colWidth - rightPad - optionHang,
      );
      wrapped.forEach((text, i) => {
        const lastLine = i === wrapped.length - 1;
        lines.push({
          text,
          indent: i === 0 ? 0 : optionHang,
          bold: false,
          size: pt,
          height: pt * settings.lineSpacing,
          marker: lastLine ? (last && answer ? answer : option.tf) : undefined,
        });
      });
    });

    if (question.mcqAnswer && !answer) {
      lines.push({
        text: `Ans: ${question.mcqAnswer}`,
        indent: 0,
        bold: true,
        size: pt,
        height: pt * settings.lineSpacing,
      });
    }
  }

  // Figures belonging to this question follow its text.
  for (const image of question.images ?? []) {
    lines.push(imageLine(image, colWidth, maxImageHeight, lineHeight * 0.3));
  }

  const height = lines.reduce((s, l) => s + l.height, 0);
  return { lines, height, ruleAfter: settings.dividers, gapAfter: lineHeight * 0.55 };
}
