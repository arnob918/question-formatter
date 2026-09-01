/**
 * Finds the vertical gutters of a multi-column source page.
 *
 * Rows are grouped by baseline, so a source that is already two-column would
 * weld its left and right columns into one row and produce nonsense. Splitting
 * the page into bands first, and reading bands left to right, avoids that. A
 * single-column page finds no gutter and is returned as one full-width band.
 */

export interface Span {
  x: number;
  width: number;
  y: number;
}

export interface Band {
  from: number;
  to: number;
}

/** Sampling resolution of the coverage histogram, in points. */
const BUCKET = 4;
/** A gutter narrower than this is ordinary word spacing, not a column break. */
const MIN_GUTTER = 14;
/** A band narrower than this cannot hold a column of text. */
const MIN_BAND = 60;
/**
 * A real gutter is empty down essentially the whole text height. Anything less
 * is a coincidental alignment of short lines.
 */
const MAX_OCCUPIED_ROWS = 0.02;

export function findBands(spans: Span[], pageWidth: number): Band[] {
  const full: Band[] = [{ from: 0, to: pageWidth }];
  if (spans.length < 12) return full;

  const buckets = Math.ceil(pageWidth / BUCKET);
  const rowsPerBucket = new Array<Set<number>>(buckets);
  for (let i = 0; i < buckets; i++) rowsPerBucket[i] = new Set();

  const distinctRows = new Set<number>();
  for (const span of spans) {
    const row = Math.round(span.y);
    distinctRows.add(row);
    const start = Math.max(0, Math.floor(span.x / BUCKET));
    const end = Math.min(buckets - 1, Math.floor((span.x + span.width) / BUCKET));
    for (let i = start; i <= end; i++) rowsPerBucket[i].add(row);
  }

  const rowCount = distinctRows.size;
  if (rowCount < 8) return full;

  const emptyThreshold = Math.max(0, Math.floor(rowCount * MAX_OCCUPIED_ROWS));
  const isEmpty = rowsPerBucket.map((rows) => rows.size <= emptyThreshold);

  // Text extent, so the page's outer margins are not mistaken for gutters.
  let firstUsed = isEmpty.findIndex((e) => !e);
  let lastUsed = -1;
  for (let i = isEmpty.length - 1; i >= 0; i--) {
    if (!isEmpty[i]) {
      lastUsed = i;
      break;
    }
  }
  if (firstUsed === -1 || lastUsed <= firstUsed) return full;

  const bands: Band[] = [];
  let bandStart = firstUsed;
  let i = firstUsed;

  while (i <= lastUsed) {
    if (!isEmpty[i]) {
      i += 1;
      continue;
    }
    let j = i;
    while (j <= lastUsed && isEmpty[j]) j += 1;
    const gutterWidth = (j - i) * BUCKET;
    if (gutterWidth >= MIN_GUTTER && (i - bandStart) * BUCKET >= MIN_BAND) {
      bands.push({ from: bandStart * BUCKET, to: i * BUCKET });
      bandStart = j;
    }
    i = j;
  }
  bands.push({ from: bandStart * BUCKET, to: (lastUsed + 1) * BUCKET });

  const usable = bands.filter((b) => b.to - b.from >= MIN_BAND);
  return usable.length > 1 ? usable : full;
}
