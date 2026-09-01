/**
 * Detects which numbering and answer conventions a paper uses.
 *
 * Rather than one hardcoded format, each convention is a candidate pattern
 * scored against the document. The scoring matters more than the patterns: a
 * bare `1.` is both a question marker and an ordinary numbered list, so a
 * pattern only wins if the numbers it captures actually run in sequence.
 */

export interface Pattern {
  name: string;
  /** Capture 1 = number or letter, capture 2 = remaining text (where present). */
  re: RegExp;
}

/** Ordered most specific first; ties in score are broken by this order. */
export const QUESTION_PATTERNS: Pattern[] = [
  { name: "n-of-m", re: /^\(\s*(\d+)\s+of\s+\d+\s*\)\s*(.*)$/i },
  { name: "question-word", re: /^question\s*[:#]?\s*(\d+)\s*[:.)\-]?\s*(.*)$/i },
  { name: "q-prefix", re: /^q\s*\.?\s*(\d+)\s*[:.)\-]\s*(.*)$/i },
  { name: "q-bare", re: /^q\s*\.?\s*(\d+)\s+(\S.*)$/i },
  { name: "plain-number", re: /^(\d+)\s*[.)]\s+(\S.*)$/ },
];

export const OPTION_PATTERNS: Pattern[] = [
  { name: "paren-wrapped", re: /^\(\s*([a-eA-E])\s*\)\s*(.*)$/ },
  { name: "letter-paren", re: /^\s*([a-eA-E])\s*\)\s*(.*)$/ },
  { name: "letter-dot", re: /^\s*([a-eA-E])\s*\.\s+(\S.*)$/ },
  { name: "roman", re: /^\s*(i{1,3}|iv|vi{0,3}|ix|x)\s*[).]\s+(\S.*)$/i },
];

export const ANSWER_PATTERNS: Pattern[] = [
  { name: "correct-ans", re: /^correct\s*ans\w*\s*[:.]?\s*\(?\s*([a-eA-E])\s*\)?/i },
  { name: "ans", re: /^ans(?:wer)?\s*[:.]\s*\(?\s*([a-eA-E])\s*\)?/i },
  { name: "key", re: /^key\s*[:.]\s*\(?\s*([a-eA-E])\s*\)?/i },
];

export interface Profile {
  question: Pattern | null;
  option: Pattern | null;
  answer: Pattern | null;
}

/**
 * Longest streak of consecutive integers stepping by exactly one.
 *
 * This is the guard against reading a numbered list, a table of contents or a
 * page footer as a question sequence: incidental numbers do not run.
 */
function longestAscendingRun(numbers: number[]): number {
  let best = numbers.length > 0 ? 1 : 0;
  let current = 1;
  for (let i = 1; i < numbers.length; i++) {
    if (numbers[i] === numbers[i - 1] + 1) {
      current += 1;
      best = Math.max(best, current);
    } else {
      current = 1;
    }
  }
  return best;
}

const MIN_RUN = 3;
/** Without options to corroborate them, a sequence must be longer to count. */
const MIN_RUN_WITHOUT_OPTIONS = 5;

export function detectProfile(texts: string[]): Profile {
  const option = pickOption(texts);
  const question = pickQuestion(texts, option !== null);
  const answer = pickAnswer(texts);
  return { question, option, answer };
}

function pickQuestion(texts: string[], hasOptions: boolean): Pattern | null {
  const minRun = hasOptions ? MIN_RUN : MIN_RUN_WITHOUT_OPTIONS;
  let best: { pattern: Pattern; run: number } | null = null;

  for (const pattern of QUESTION_PATTERNS) {
    const numbers: number[] = [];
    for (const text of texts) {
      const match = text.match(pattern.re);
      if (match) numbers.push(Number(match[1]));
    }
    if (numbers.length < minRun) continue;

    const run = longestAscendingRun(numbers);
    if (run < minRun) continue;
    // Strictly greater keeps the earlier, more specific pattern on a tie.
    if (best === null || run > best.run) best = { pattern, run };
  }

  return best?.pattern ?? null;
}

function pickOption(texts: string[]): Pattern | null {
  let best: { pattern: Pattern; count: number } | null = null;

  for (const pattern of OPTION_PATTERNS) {
    let count = 0;
    let sequences = 0;

    for (const text of texts) {
      const match = text.match(pattern.re);
      if (!match) continue;
      count += 1;
      // An option list restarts at "a" (or "i"); how often it restarts is what
      // separates real option blocks from a stray "a." in prose.
      const letter = match[1].toLowerCase();
      if (letter === "a" || letter === "i") sequences += 1;
    }

    if (count < MIN_RUN || sequences < 2) continue;
    if (best === null || count > best.count) best = { pattern, count };
  }

  return best?.pattern ?? null;
}

function pickAnswer(texts: string[]): Pattern | null {
  let best: { pattern: Pattern; count: number } | null = null;
  for (const pattern of ANSWER_PATTERNS) {
    const count = texts.filter((t) => pattern.re.test(t)).length;
    if (count === 0) continue;
    if (best === null || count > best.count) best = { pattern, count };
  }
  return best?.pattern ?? null;
}

/** Whether a page's text looks like it carries question structure. */
export function looksLikeQuestions(texts: string[]): boolean {
  return detectProfile(texts).question !== null;
}
