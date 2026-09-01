import type { HeaderFields, Option, Paper, Question } from "../types";
import type { Row } from "./rows";

/** "(1 of 50 ) Deep structures ..." — opens a question. */
const QUESTION_RE = /^\(\s*(\d+)\s+of\s+\d+\s*\)\s*(.*)$/i;
/**
 * "a) Foo", "d)Bar", " e) Baz" — opens an option. The source contains both
 * missing spaces after the bracket and leading spaces before the letter.
 */
const OPTION_RE = /^\s*([a-e])\s*\)\s*(.*)$/;
/** "Correct Ans : D" — the answer of a single-best-answer question. */
const ANSWER_RE = /^correct\s*ans\w*\s*[:.]?\s*([a-e])\b/i;

const HEADER_LABELS: Array<{ key: keyof HeaderFields; re: RegExp }> = [
  { key: "exam", re: /^exam\s*[:.]\s*(.*)$/i },
  { key: "course", re: /^course\s*[:.]\s*(.*)$/i },
  { key: "batch", re: /^batch\s*[:.]\s*(.*)$/i },
  { key: "year", re: /^year\s*[:.]\s*(.*)$/i },
];

export interface SegmentResult {
  header: HeaderFields;
  questions: Question[];
}

/**
 * Turn reconstructed rows into a header block and a list of questions.
 *
 * Rows that match none of the structural patterns are continuations: the
 * source wraps long stems and long options onto unmarked following lines, so
 * they append to whichever element is currently open.
 */
export function segment(rows: Row[]): SegmentResult {
  const firstQuestion = rows.findIndex((r) => QUESTION_RE.test(r.text));
  const headerRows = firstQuestion === -1 ? rows : rows.slice(0, firstQuestion);
  const bodyRows = firstQuestion === -1 ? [] : rows.slice(firstQuestion);

  return { header: parseHeader(headerRows), questions: parseQuestions(bodyRows) };
}

function parseHeader(rows: Row[]): HeaderFields {
  const header: HeaderFields = { centre: [] };
  let openLabel: "exam" | "course" | "batch" | "year" | null = null;

  for (const row of rows) {
    if (row.text === "") continue;

    const matched = HEADER_LABELS.map((l) => ({ l, m: row.text.match(l.re) })).find((x) => x.m);
    if (matched && matched.m) {
      const key = matched.l.key as "exam" | "course" | "batch" | "year";
      header[key] = matched.m[1].trim();
      openLabel = key;
      continue;
    }

    // Unlabelled line: a continuation of the previous label if one is open,
    // otherwise part of the centre/title block above the labels.
    if (openLabel) header[openLabel] = `${header[openLabel]} ${row.text}`.trim();
    else header.centre.push(row.text);
  }

  return header;
}

function parseQuestions(rows: Row[]): Question[] {
  const questions: Question[] = [];
  let question: Question | null = null;
  let openOption: Option | null = null;
  /** Where an unmarked continuation line should append. */
  let target: "stem" | "option" | null = null;

  for (const row of rows) {
    const startQuestion = row.text.match(QUESTION_RE);
    if (startQuestion) {
      question = {
        number: Number(startQuestion[1]),
        stem: startQuestion[2].trim(),
        options: [],
        kind: "mcq",
      };
      questions.push(question);
      openOption = null;
      target = "stem";
      continue;
    }

    if (!question) continue;

    const answer = row.text.match(ANSWER_RE);
    if (answer) {
      question.mcqAnswer = answer[1].toUpperCase();
      openOption = null;
      target = null;
      continue;
    }

    const startOption = row.text.match(OPTION_RE);
    if (startOption) {
      openOption = { letter: startOption[1].toLowerCase(), text: startOption[2].trim() };
      question.options.push(openOption);
      target = "option";
      // A marker on the option's own line belongs to that option.
      if (row.marker) openOption.tf = row.marker;
      continue;
    }

    // A marker-only row: the source centres the marker of a wrapped option
    // between its two text lines, so it lands on neither. It always belongs to
    // the option that is currently open.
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
    q.kind = q.options.some((o) => o.tf) ? "tf" : "mcq";
  }

  return questions;
}

let paperSeq = 0;

export function makePaper(name: string, result: SegmentResult, sourcePageCount: number): Paper {
  paperSeq += 1;
  return {
    id: `paper-${paperSeq}`,
    name,
    header: result.header,
    questions: result.questions,
    sourcePageCount,
  };
}
