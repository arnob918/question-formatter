import type { jsPDF } from "jspdf";

export interface FontSpec {
  family: string;
  bold: boolean;
  size: number;
}

/** Font size at which widths are cached; real widths scale down from here. */
const REFERENCE_SIZE = 1000;

/**
 * Caches text widths independently of font size.
 *
 * jsPDF computes the width of a standard-font string by summing per-character
 * widths, so widths are exactly additive across a join and exactly linear in
 * font size (both verified against the library). One measurement per distinct
 * word therefore serves every size and every column width in a pass - a single
 * layout already measures at five sizes (body, prose heading, paper heading and
 * two masthead sizes), and wrapping would otherwise re-measure a growing prefix
 * once per appended word.
 *
 * The cache lives and dies with one layout pass. Nothing about it is
 * pass-specific, so an autofit sweep could share one across its probes, but
 * measuring is not what a sweep spends its time on: keeping the measurer inside
 * the pass is what keeps the rule below simple.
 *
 * Measuring mutates the document's current font, so all measurement must
 * finish before any drawing begins.
 */
export class TextMeasurer {
  private readonly cache = new Map<string, number>();
  private readonly doc: jsPDF;

  constructor(doc: jsPDF) {
    this.doc = doc;
  }

  /** Width of `text` (which may contain spaces) at the given font. */
  width(text: string, font: FontSpec): number {
    return this.referenceWidth(text, font) * (font.size / REFERENCE_SIZE);
  }

  private referenceWidth(text: string, font: FontSpec): number {
    const key = `${font.family} ${font.bold ? "b" : "n"} ${text}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;

    this.doc.setFont(font.family, font.bold ? "bold" : "normal");
    this.doc.setFontSize(REFERENCE_SIZE);
    const width = this.doc.getTextWidth(text);
    this.cache.set(key, width);
    return width;
  }
}

/**
 * Greedy word wrap with independent first-line and continuation widths.
 *
 * jsPDF's own `splitTextToSize` wraps to a single width, which cannot express
 * the hanging indents this layout needs.
 */
export function wrapText(
  measurer: TextMeasurer,
  text: string,
  font: FontSpec,
  firstWidth: number,
  restWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  const spaceWidth = measurer.width(" ", font);
  const limit = () => Math.max(1, lines.length === 0 ? firstWidth : restWidth);

  let line = "";
  let lineWidth = 0;

  /** Split a token wider than the column so it cannot overflow. */
  const breakWord = (word: string) => {
    let rest = word;
    while (rest.length > 1 && measurer.width(rest, font) > limit()) {
      let cut = 1;
      while (cut < rest.length && measurer.width(rest.slice(0, cut + 1), font) <= limit()) {
        cut += 1;
      }
      if (cut >= rest.length) break;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
    lineWidth = measurer.width(rest, font);
  };

  const startLine = (word: string, wordWidth: number) => {
    if (wordWidth > limit()) {
      breakWord(word);
    } else {
      line = word;
      lineWidth = wordWidth;
    }
  };

  for (const word of words) {
    const wordWidth = measurer.width(word, font);

    if (line === "") {
      startLine(word, wordWidth);
      continue;
    }

    const joined = lineWidth + spaceWidth + wordWidth;
    if (joined > limit()) {
      lines.push(line);
      line = "";
      lineWidth = 0;
      startLine(word, wordWidth);
    } else {
      line = `${line} ${word}`;
      lineWidth = joined;
    }
  }

  if (line !== "") lines.push(line);
  return lines;
}
