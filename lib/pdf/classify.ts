import type { Run, RunMode } from "../types";

export interface PageFeatures {
  /** 1-based. */
  page: number;
  /** Non-whitespace characters of extractable text. */
  textChars: number;
  /** Rows on this page matching the document's detected question pattern. */
  questionMarkers: number;
  /** Median rendered font size of the page's text, in points. */
  medianTextSize: number;
}

/**
 * A page with question markers and at least this much text is worth parsing
 * structurally even if figures dominate it: its images are placed inline.
 */
const MIN_CHARS_FOR_QUESTIONS = 60;
/**
 * Below this there is nothing worth re-flowing, so the page is tiled whole.
 *
 * This is deliberately high. A prose page of 10pt text holds several thousand
 * characters, while a lecture slide holds a few hundred - and a slide is the
 * case that matters, because re-flowing 300 characters into narrow columns
 * produces a worse page than simply shrinking the original.
 */
const MIN_CHARS_FOR_TEXT = 600;
/** Text set this large is presentation, not body copy. */
const MAX_BODY_SIZE = 16;
/** A single question-pattern hit is weak evidence; two on one page is not. */
const MIN_MARKERS_PER_PAGE = 2;
/**
 * At either end of a document, a page with less text than this is a straggler —
 * an answer or a caption that spilled off the page before it — rather than a
 * page in its own right. Tiling one reprints a whole sheet to show a single
 * line that the re-flowed text already carries.
 */
const MAX_STRAGGLER_CHARS = 60;

export function classifyPage(features: PageFeatures): RunMode {
  // Question structure wins over image coverage: a paper whose questions refer
  // to diagrams is still a question paper, and the diagrams travel with it.
  if (features.questionMarkers >= MIN_MARKERS_PER_PAGE && features.textChars >= MIN_CHARS_FOR_QUESTIONS) {
    return "questions";
  }
  if (features.textChars < MIN_CHARS_FOR_TEXT || features.medianTextSize > MAX_BODY_SIZE) {
    return "tile";
  }
  return "prose";
}

/**
 * Collapse per-page classifications into contiguous runs.
 *
 * A short stretch surrounded by agreeing neighbours is absorbed into them: one
 * sparse page in the middle of a question paper is a thin page, not a change of
 * document, and fragmenting the run there would split the output pointlessly.
 * The same holds at the ends of a document, where a run has only one neighbour,
 * for a page too empty to be anything but a spill-over from the page before.
 */
export function classify(features: PageFeatures[]): Run[] {
  if (features.length === 0) return [];

  const modes = features.map(classifyPage);
  smooth(modes, features);

  const runs: Run[] = [];
  for (let i = 0; i < modes.length; i++) {
    const last = runs[runs.length - 1];
    if (last && last.mode === modes[i] && last.to === features[i].page - 1) {
      last.to = features[i].page;
    } else {
      runs.push({
        from: features[i].page,
        to: features[i].page,
        mode: modes[i],
        detected: modes[i],
      });
    }
  }
  return runs;
}

/** Absorb runs of 1-2 pages into the neighbours that clearly own them. */
function smooth(modes: RunMode[], features: PageFeatures[]): void {
  const MAX_ABSORBED = 2;
  let i = 0;
  while (i < modes.length) {
    let j = i;
    while (j < modes.length && modes[j] === modes[i]) j += 1;
    const length = j - i;
    const before = i > 0 ? modes[i - 1] : null;
    const after = j < modes.length ? modes[j] : null;

    // In the middle of a document, agreeing neighbours on both sides decide.
    // At either end there is only one neighbour, so it may claim the run only
    // when the run carries no content of its own — otherwise the opening pages
    // of a paper could be swallowed by whatever happens to follow them.
    const atEdge = before === null || after === null;
    const context = atEdge ? before ?? after : before === after ? before : null;
    const claimable =
      !atEdge || features.slice(i, j).every((f) => f.textChars <= MAX_STRAGGLER_CHARS);

    if (length <= MAX_ABSORBED && context !== null && claimable) {
      for (let k = i; k < j; k++) modes[k] = context;
    }
    i = j;
  }
}
