import type { RawItem } from "./rows";

/** Only this many lines at each edge of a page can be header or footer. */
const EDGE_LINES = 2;
/** A running fixture stands at least this many line pitches clear of the body. */
const MIN_GAP_PITCHES = 1.8;
/** Below this many pages a repeat is a coincidence, not a running fixture. */
const MIN_PAGES = 3;
/** A running fixture appears on most pages, not merely on a few. */
const MIN_PAGE_SHARE = 0.6;
/** Baselines are bucketed this coarsely (points) before being compared. */
const Y_BUCKET = 6;

/**
 * Find the runs that make up repeated running headers and footers.
 *
 * A PDF printed from a browser carries the source URL, a timestamp and a page
 * number in its margins. Left in, they are not merely noise: they append to
 * whichever option was open at the foot of the page, and — being right-aligned —
 * they sit exactly where a true/false column sits, which both hides that column
 * from detection and pads the right of the page until it reads as a second
 * text column.
 *
 * Repetition is the signal, not position, so nothing here assumes a page size
 * or a margin. Digits are masked before comparing, so `Page 1 of 10` and
 * `Page 2 of 10` count as the same line.
 *
 * @param pages Each page's visual lines, bottom-most line first.
 */
export function findFurniture(pages: RawItem[][][]): Set<RawItem> {
  const furniture = new Set<RawItem>();
  if (pages.length < MIN_PAGES) return furniture;

  const pagesByKey = new Map<string, Set<number>>();
  pages.forEach((lines, page) => {
    for (const line of edges(lines)) {
      const key = lineKey(line);
      const seen = pagesByKey.get(key) ?? new Set<number>();
      seen.add(page);
      pagesByKey.set(key, seen);
    }
  });

  const needed = Math.max(MIN_PAGES, Math.ceil(pages.length * MIN_PAGE_SHARE));
  const repeated = new Set<string>();
  for (const [key, seen] of pagesByKey) if (seen.size >= needed) repeated.add(key);
  if (repeated.size === 0) return furniture;

  for (const lines of pages) {
    for (const line of edges(lines)) {
      if (repeated.has(lineKey(line))) for (const item of line) furniture.add(item);
    }
  }

  return furniture;
}

/**
 * The lines of a page that could be a header or a footer: the outermost few,
 * and only when they stand clear of the body text.
 *
 * The gap is what separates a fixture from ordinary content. Without it, a page
 * whose first line happens to read the same as the next page's — a worksheet,
 * a table continued across pages — would have real content taken for a header
 * purely because it repeats.
 */
function edges(lines: RawItem[][]): RawItem[][] {
  const pitch = medianPitch(lines);
  return [...edgeRun(lines, pitch), ...edgeRun([...lines].reverse(), pitch)];
}

/** The run of lines at one end of a page, which `lines` starts from. */
function edgeRun(lines: RawItem[][], pitch: number): RawItem[][] {
  const limit = Math.min(EDGE_LINES, lines.length - 1);
  for (let i = 0; i < limit; i++) {
    const gap = Math.abs(lines[i + 1][0].y - lines[i][0].y);
    if (gap > pitch * MIN_GAP_PITCHES) return lines.slice(0, i + 1);
  }
  return [];
}

/** The page's usual line pitch, so the gap test needs no absolute measurement. */
function medianPitch(lines: RawItem[][]): number {
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const gap = Math.abs(lines[i][0].y - lines[i - 1][0].y);
    if (gap > 0 && gap < 100) gaps.push(gap);
  }
  if (gaps.length === 0) return 12;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/**
 * A line's identity for counting repeats: its height, coarsely bucketed so a
 * baseline that drifts by a fraction of a point still matches, and its text
 * with digits masked so a page number matches the same line on every page.
 */
function lineKey(line: RawItem[]): string {
  const text = line
    .map((it) => it.str)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\d+/g, "#");
  return `${Math.round(line[0].y / Y_BUCKET)}|${text}`;
}
