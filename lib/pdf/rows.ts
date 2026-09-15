import type { ImageBlock, TF } from "../types";
import { findBands, type Span } from "./columns";
import { findFurniture } from "./furniture";

/** A single positioned text run as reported by pdf.js `getTextContent()`. */
export interface RawItem {
  str: string;
  /** PDF user-space x of the run's left edge. */
  x: number;
  /** PDF user-space y of the baseline (origin bottom-left, so larger = higher). */
  y: number;
  /** Rendered width, used for gutter detection. */
  width?: number;
  /** Rendered font size, used to spot headings. */
  size?: number;
}

/** One reconstructed visual line. */
export interface Row {
  page: number;
  y: number;
  /** Left edge of the row's text. */
  x: number;
  /** Body text, whitespace-collapsed and trimmed. Empty for marker-only rows. */
  text: string;
  /** The right-hand true/false marker, when this row carries one. */
  marker?: TF;
  /** Largest font size on the row. */
  size: number;
  /**
   * A figure that sits at this point in the reading order. Carried on a row so
   * segmentation attaches it to whichever question or paragraph is open,
   * without needing a second traversal.
   */
  image?: ImageBlock;
  /**
   * A repeated running header or footer rather than content. Segmentation skips
   * these; they stay in the stream because figure extraction crops the gaps
   * between text, and a gap measured as if the page ended above its footer
   * would crop the footer back in as a picture of itself.
   */
  furniture?: boolean;
}

export interface BuildRowsOptions {
  /** Page width in points, per page, for gutter detection. */
  pageWidths?: number[];
}

/**
 * Runs whose baselines differ by less than this belong to the same visual line.
 * The tightest genuine gap seen in a real paper is 9pt (a marker centred
 * against a two-line option), so 4 separates lines without merging two.
 */
export const ROW_Y_TOL = 4;

/** A marker column needs at least this many markers to be believable. */
const MIN_MARKERS = 6;
/** Markers sit in a narrow band; wider spread than this is not a column. */
const MAX_MARKER_SPREAD = 12;
/** A marker stands at least this far clear of the text on its own line. */
const MARKER_CLEARANCE = 4;

/**
 * Group positioned runs into visual lines, splitting each line into body text
 * and an optional right-hand true/false marker.
 *
 * Whitespace-only runs are preserved as single spaces rather than discarded:
 * a source commonly emits the gap between a question number and its stem as
 * its own run, so dropping them would weld words together.
 */
export function buildRows(pages: RawItem[][], options: BuildRowsOptions = {}): Row[] {
  // Running headers and footers are found, and then held out of every
  // measurement below. A right-aligned footer otherwise reads as body text out
  // where the true/false column lives, and pads the right of a page until the
  // gutter finder calls that strip a second column of text.
  const furniture = findFurniture(pages.map(edgeFirstLines));
  const content =
    furniture.size === 0 ? pages : pages.map((items) => items.filter((it) => !furniture.has(it)));

  const markerMinX = detectMarkerColumn(content);
  const rows: Row[] = [];

  content.forEach((items, pageIndex) => {
    const page = pageIndex + 1;
    const visible = items.filter((it) => it.str !== "");

    if (visible.length > 0) {
      const pageWidth = options.pageWidths?.[pageIndex] ?? inferPageWidth(visible);
      const spans: Span[] = visible
        .filter((it) => it.str.trim() !== "")
        .map((it) => ({ x: it.x, width: it.width ?? 0, y: it.y }));
      const bands = findBands(spans, pageWidth);

      // Read band by band, left to right, so a two-column source is not welded.
      for (const band of bands) {
        const inBand =
          bands.length === 1
            ? visible
            : visible.filter((it) => it.x >= band.from - 1 && it.x < band.to + 1);
        if (inBand.length === 0) continue;

        inBand.sort((a, b) => b.y - a.y || a.x - b.x);
        for (const line of groupByBaseline(inBand)) {
          const row = toRow(page, line, markerMinX);
          if (row) rows.push(row);
        }
      }
    }

    rows.push(...furnitureRows(page, pages[pageIndex], furniture));
  });

  return rows;
}

/**
 * Group runs into visual lines by baseline. Callers sort first, because reading
 * order differs by purpose: down the page for content, up from the foot when
 * looking for a footer.
 */
export function groupByBaseline(runs: RawItem[]): RawItem[][] {
  const lines: RawItem[][] = [];
  let current: RawItem[] = [];

  for (const run of runs) {
    if (current.length > 0 && Math.abs(current[0].y - run.y) >= ROW_Y_TOL) {
      lines.push(current);
      current = [];
    }
    current.push(run);
  }
  if (current.length > 0) lines.push(current);

  return lines;
}

/** A page's visual lines, bottom-most first, as furniture detection wants them. */
function edgeFirstLines(items: RawItem[]): RawItem[][] {
  const runs = items
    .filter((it) => it.str.trim() !== "")
    .sort((a, b) => a.y - b.y || a.x - b.x);
  return groupByBaseline(runs);
}

/** The rows of one page's running header and footer, flagged as not content. */
function furnitureRows(page: number, items: RawItem[], furniture: Set<RawItem>): Row[] {
  if (furniture.size === 0) return [];
  const own = items.filter((it) => furniture.has(it));
  if (own.length === 0) return [];

  own.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Row[] = [];
  for (const line of groupByBaseline(own)) {
    // No marker column applies: a `T` in a footer is a letter, not an answer.
    const row = toRow(page, line, Number.POSITIVE_INFINITY);
    if (row) rows.push({ ...row, furniture: true });
  }
  return rows;
}

function inferPageWidth(items: RawItem[]): number {
  let max = 0;
  for (const item of items) max = Math.max(max, item.x + (item.width ?? 0));
  // Round up to a plausible page width rather than the exact text extent.
  return Math.max(max + 40, 400);
}

const isMarkerText = (text: string) => text === "T" || text === "F" || text === "(T)" || text === "(F)";
const markerValue = (text: string): TF => (text.includes("T") ? "T" : "F");

/**
 * Locate the x of a right-hand true/false answer column, if there is one.
 *
 * This used to be the constant 450, which silently assumed a Letter-width
 * source; an A4 paper would put body text past it. Instead the markers find
 * themselves: bare T/F runs that cluster tightly, and that stand alone at the
 * right end of lines which carry text. Returns Infinity when there is no such
 * column, so no run is ever treated as a marker.
 */
function detectMarkerColumn(pages: RawItem[][]): number {
  const markerXs: number[] = [];

  for (const items of pages) {
    for (const item of items) {
      if (isMarkerText(item.str.trim())) markerXs.push(item.x);
    }
  }

  if (markerXs.length < MIN_MARKERS) return Number.POSITIVE_INFINITY;

  markerXs.sort((a, b) => a - b);
  // Use the upper cluster: a paper may also contain "T" as body text on the left.
  const median = markerXs[Math.floor(markerXs.length / 2)];
  const cluster = markerXs.filter((x) => Math.abs(x - median) <= MAX_MARKER_SPREAD);
  if (cluster.length < MIN_MARKERS) return Number.POSITIVE_INFINITY;

  const left = cluster[0];
  const right = cluster[cluster.length - 1];
  if (countParked(pages, left, right) < MIN_MARKERS) return Number.POSITIVE_INFINITY;

  return left - 10;
}

/**
 * How many clustered candidates are genuinely parked out in the margin: the
 * right-most thing on a line that carries text, with clear space before them.
 *
 * The test used to be global — the cluster had to sit right of the 95th
 * percentile of where runs begin — and a single right-aligned element anywhere
 * in the document could defeat it. A printed footer beginning at x=551 was
 * enough to hide a marker column at x=557 across a whole paper. Asking about
 * the line each candidate actually sits on cannot be thrown off that way.
 */
function countParked(pages: RawItem[][], from: number, to: number): number {
  let parked = 0;

  for (const items of pages) {
    const runs = items
      .filter((it) => it.str.trim() !== "")
      .sort((a, b) => b.y - a.y || a.x - b.x);

    for (const line of groupByBaseline(runs)) {
      const candidates = line.filter(
        (it) => it.x >= from && it.x <= to && isMarkerText(it.str.trim()),
      );
      if (candidates.length === 0) continue;

      // A marker centred between the two lines of a wrapped option sits on a
      // line of its own and says nothing either way; it just does not count.
      const text = line.filter((it) => !candidates.includes(it));
      if (text.length === 0) continue;

      const leftmost = Math.min(...candidates.map((c) => c.x));
      if (text.every((it) => it.x + (it.width ?? 0) <= leftmost - MARKER_CLEARANCE)) {
        parked += candidates.length;
      }
    }
  }

  return parked;
}

function toRow(page: number, items: RawItem[], markerMinX: number): Row | null {
  let marker: TF | undefined;
  const bodyParts: string[] = [];
  let x = Number.POSITIVE_INFINITY;
  let size = 0;

  for (const item of items) {
    const trimmed = item.str.trim();
    if (item.x >= markerMinX && isMarkerText(trimmed)) {
      marker = markerValue(trimmed);
      continue;
    }
    if (trimmed !== "") {
      x = Math.min(x, item.x);
      size = Math.max(size, item.size ?? 0);
    }
    // Keep whitespace-only runs as a separator, not as content.
    bodyParts.push(trimmed === "" ? " " : item.str);
  }

  let text = bodyParts.join("").replace(/\s+/g, " ").trim();

  // Defensive: some producers weld the marker onto the end of the body run.
  if (marker === undefined && markerMinX !== Number.POSITIVE_INFINITY) {
    const welded = text.match(/^(.*\S)\s+([TF])$/);
    if (welded) {
      text = welded[1];
      marker = welded[2] as TF;
    }
  }

  if (text === "" && marker === undefined) return null;
  return {
    page,
    y: items[0].y,
    x: Number.isFinite(x) ? x : 0,
    text,
    marker,
    size,
  };
}
