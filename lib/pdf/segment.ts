import type { HeaderFields, Option, ProseBlock, Question } from "../types";
import { detectProfile, type Pattern, type Profile } from "./profiles";
import type { Row } from "./rows";

const HEADER_LABELS: Array<{ key: "exam" | "course" | "batch" | "year"; re: RegExp }> = [
  { key: "exam", re: /^exam\s*[:.]\s*(.*)$/i },
  { key: "course", re: /^course\s*[:.]\s*(.*)$/i },
  { key: "batch", re: /^batch\s*[:.]\s*(.*)$/i },
  { key: "year", re: /^year\s*[:.]\s*(.*)$/i },
];

export interface SegmentResult {
  header: HeaderFields;
  questions: Question[];
  prose: ProseBlock[];
  profile: Profile;
}

/**
 * Turn reconstructed rows into a header block, questions and prose.
 *
 * The conventions used are detected rather than assumed, so the same code path
 * handles `(1 of 50 )` with a true/false column and `Q 1:` with no options at
 * all. Rows that match none of the structural patterns are continuations: a
 * source wraps long stems and long options onto unmarked following lines, so
 * they append to whichever element is currently open.
 */
export function segment(allRows: Row[]): SegmentResult {
  // A running header or footer is not content. Left in, it matches none of the
  // structural patterns and so appends to whichever option was open at the foot
  // of the page, carrying a URL and a page number into the answer.
  const rows = allRows.filter((r) => !r.furniture);
  const profile = detectProfile(rows.map((r) => r.text));

  if (!profile.question) {
    return { header: { centre: [] }, questions: [], prose: parseProse(rows), profile };
  }

  const questionRe = profile.question.re;
  const firstQuestion = rows.findIndex((r) => questionRe.test(r.text));
  const headerRows = firstQuestion === -1 ? [] : rows.slice(0, firstQuestion);
  const bodyRows = firstQuestion === -1 ? rows : rows.slice(firstQuestion);

  return {
    header: parseHeader(headerRows),
    questions: parseQuestions(bodyRows, profile),
    // Anything before the first question is masthead, not prose.
    prose: [],
    profile,
  };
}

function parseHeader(rows: Row[]): HeaderFields {
  const header: HeaderFields = { centre: [] };
  let openLabel: "exam" | "course" | "batch" | "year" | null = null;

  for (const row of rows) {
    if (row.text === "") continue;

    const matched = HEADER_LABELS.map((l) => ({ l, m: row.text.match(l.re) })).find((x) => x.m);
    if (matched && matched.m) {
      header[matched.l.key] = matched.m[1].trim();
      openLabel = matched.l.key;
      continue;
    }

    // Unlabelled line: a continuation of the previous label if one is open,
    // otherwise part of the centre/title block above the labels.
    if (openLabel) header[openLabel] = `${header[openLabel]} ${row.text}`.trim();
    else header.centre.push(row.text);
  }

  return header;
}

function parseQuestions(rows: Row[], profile: Profile): Question[] {
  const questions: Question[] = [];
  let question: Question | null = null;
  let openOption: Option | null = null;
  let target: "stem" | "option" | null = null;

  const matchOption = (text: string) => (profile.option ? text.match(profile.option.re) : null);
  const matchAnswer = (text: string) => (profile.answer ? text.match(profile.answer.re) : null);

  for (const row of rows) {
    const startQuestion = row.text.match(profile.question!.re);
    if (startQuestion) {
      question = {
        number: Number(startQuestion[1]),
        stem: (startQuestion[2] ?? "").trim(),
        options: [],
        kind: "open",
        page: row.page,
      };
      questions.push(question);
      openOption = null;
      target = "stem";
      continue;
    }

    if (!question) continue;

    if (row.image) {
      (question.images ??= []).push(row.image);
      if (row.text === "") continue;
    }

    const answer = matchAnswer(row.text);
    if (answer) {
      question.mcqAnswer = answer[1].toUpperCase();
      openOption = null;
      target = null;
      continue;
    }

    const startOption = matchOption(row.text);
    if (startOption) {
      openOption = { letter: startOption[1].toLowerCase(), text: (startOption[2] ?? "").trim() };
      question.options.push(openOption);
      target = "option";
      // A marker on the option's own line belongs to that option.
      if (row.marker) openOption.tf = row.marker;
      continue;
    }

    // A marker-only row: a wrapped option's marker is centred between its two
    // text lines and so lands on neither. It belongs to the open option.
    if (row.text === "" && row.marker) {
      if (openOption && !openOption.tf) openOption.tf = row.marker;
      continue;
    }

    if (row.text === "") continue;

    // Continuation of a wrapped stem or option.
    if (target === "option" && openOption) {
      openOption.text = `${openOption.text} ${row.text}`.trim();
      if (row.marker && !openOption.tf) openOption.tf = row.marker;
    } else if (target === "stem") {
      question.stem = `${question.stem} ${row.text}`.trim();
    }
  }

  for (const q of questions) {
    q.kind = q.options.some((o) => o.tf) ? "tf" : q.options.length > 0 ? "mcq" : "open";
  }

  return questions;
}

/**
 * Group rows into paragraphs for documents with no question structure.
 *
 * A paragraph break is a vertical gap noticeably larger than the run of line
 * pitches around it, which is more reliable across sources than any fixed
 * measurement. A short line set in a larger face is treated as a heading.
 */
function parseProse(rows: Row[]): ProseBlock[] {
  const body = rows.filter((r) => r.text !== "" || r.image);
  if (body.length === 0) return [];

  const pitch = medianPitch(body);
  const bodySize = medianSize(body);
  const blocks: ProseBlock[] = [];
  let open: ProseBlock | null = null;

  for (let i = 0; i < body.length; i++) {
    const row = body[i];
    const previous = i > 0 ? body[i - 1] : null;


    const isHeading =
      row.size > bodySize * 1.15 && row.text.length < 90 && !/[.,;:]$/.test(row.text);

    // A page break starts a new paragraph; a column break within a page is
    // usually mid-paragraph, so the text continues.
    const pageChanged = previous !== null && previous.page !== row.page;
    const columnRestart = previous !== null && !pageChanged && row.y > previous.y;
    const gap = previous !== null && !pageChanged && !columnRestart ? previous.y - row.y : 0;
    const newParagraph = previous !== null && (pageChanged || gap > pitch * 1.6);

    if (row.text === "" && row.image) {
      // A figure with no text of its own belongs to the paragraph above it.
      if (open) (open.images ??= []).push(row.image);
      else blocks.push({ kind: "paragraph", text: "", images: [row.image], page: row.page });
      continue;
    }

    if (open === null || isHeading || newParagraph || open.kind === "heading") {
      open = { kind: isHeading ? "heading" : "paragraph", text: row.text, page: row.page };
      blocks.push(open);
    } else {
      open.text = `${open.text} ${row.text}`.trim();
    }
    if (row.image) (open.images ??= []).push(row.image);
  }

  return blocks;
}

function medianPitch(rows: Row[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].page !== rows[i - 1].page) continue;
    const gap = rows[i - 1].y - rows[i].y;
    if (gap > 0 && gap < 100) gaps.push(gap);
  }
  if (gaps.length === 0) return 12;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

function medianSize(rows: Row[]): number {
  const sizes = rows.map((r) => r.size).filter((s) => s > 0);
  if (sizes.length === 0) return 10;
  sizes.sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)];
}

export type { Pattern, Profile };
