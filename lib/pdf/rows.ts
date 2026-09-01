import type { ImageBlock, TF } from "../types";
import { findBands, type Span } from "./columns";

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

/**
 * Group positioned runs into visual lines, splitting each line into body text
 * and an optional right-hand true/false marker.
 *
 * Whitespace-only runs are preserved as single spaces rather than discarded:
 * a source commonly emits the gap between a question number and its stem as
 * its own run, so dropping them would weld words together.
 */
export function buildRows(pages: RawItem[][], options: BuildRowsOptions = {}): Row[] {
  const markerMinX = detectMarkerColumn(pages);
  const rows: Row[] = [];

  pages.forEach((items, pageIndex) => {
    const page = pageIndex + 1;
    const visible = items.filter((it) => it.str !== "");
    if (visible.length === 0) return;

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

      let current: RawItem[] = [];
      const flush = () => {
        if (current.length === 0) return;
        const row = toRow(page, current, markerMinX);
        if (row) rows.push(row);
        current = [];
      };

      for (const item of inBand) {
        if (current.length > 0 && Math.abs(current[0].y - item.y) >= ROW_Y_TOL) flush();
        current.push(item);
      }
      flush();
    }
  });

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
 * themselves: bare T/F runs that cluster tightly, well to the right of where
 * body text starts. Returns Infinity when there is no such column, so no run
 * is ever treated as a marker.
 */
function detectMarkerColumn(pages: RawItem[][]): number {
  const markerXs: number[] = [];
  const bodyXs: number[] = [];

  for (const items of pages) {
    for (const item of items) {
      const trimmed = item.str.trim();
      if (trimmed === "") continue;
      if (isMarkerText(trimmed)) markerXs.push(item.x);
      else bodyXs.push(item.x);
    }
  }

  if (markerXs.length < MIN_MARKERS) return Number.POSITIVE_INFINITY;

  markerXs.sort((a, b) => a - b);
  // Use the upper cluster: a paper may also contain "T" as body text on the left.
  const median = markerXs[Math.floor(markerXs.length / 2)];
  const cluster = markerXs.filter((x) => Math.abs(x - median) <= MAX_MARKER_SPREAD);
  if (cluster.length < MIN_MARKERS) return Number.POSITIVE_INFINITY;

  bodyXs.sort((a, b) => a - b);
  const bodyRight = bodyXs.length > 0 ? bodyXs[Math.floor(bodyXs.length * 0.95)] : 0;
  const clusterLeft = cluster[0];

  // The column must sit clear of where body text begins, or it is just text.
  if (clusterLeft <= bodyRight + 20) return Number.POSITIVE_INFINITY;

  return clusterLeft - 10;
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
