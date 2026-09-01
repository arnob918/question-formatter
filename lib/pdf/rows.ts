import type { TF } from "../types";

/** A single positioned text run as reported by pdf.js `getTextContent()`. */
export interface RawItem {
  str: string;
  /** PDF user-space x of the run's left edge. */
  x: number;
  /** PDF user-space y of the baseline (origin bottom-left, so larger = higher). */
  y: number;
}

/** One reconstructed visual line. */
export interface Row {
  page: number;
  y: number;
  /** Body text, whitespace-collapsed and trimmed. Empty for marker-only rows. */
  text: string;
  /** The right-hand true/false marker, when this row carries one. */
  marker?: TF;
}

/**
 * Any bare "T"/"F" run starting at or beyond this x is an answer marker rather
 * than body text. In the source format markers sit at x=529.5 while the widest
 * body run starts at x=273.7, so the threshold has a very large margin.
 */
export const MARKER_MIN_X = 450;

/**
 * Runs whose baselines differ by less than this belong to the same visual line.
 * The source uses a 19.5pt line pitch and the tightest genuine gap observed is
 * 9pt (a marker centred against a two-line option), so 4 separates lines
 * without ever merging two of them.
 */
export const ROW_Y_TOL = 4;

/**
 * Group positioned runs into visual lines, splitting each line into body text
 * and an optional right-hand true/false marker.
 *
 * Whitespace-only runs are preserved as single spaces rather than discarded:
 * the source emits the gap between a question number and its stem as its own
 * run, so dropping them would weld words together.
 */
export function buildRows(pages: RawItem[][]): Row[] {
  const rows: Row[] = [];

  pages.forEach((items, pageIndex) => {
    const page = pageIndex + 1;

    const visible = items.filter((it) => it.str !== "");
    // Reading order: top to bottom, then left to right.
    visible.sort((a, b) => b.y - a.y || a.x - b.x);

    let current: RawItem[] = [];
    const flush = () => {
      if (current.length === 0) return;
      const row = toRow(page, current);
      if (row) rows.push(row);
      current = [];
    };

    for (const item of visible) {
      if (current.length > 0 && Math.abs(current[0].y - item.y) >= ROW_Y_TOL) flush();
      current.push(item);
    }
    flush();
  });

  return rows;
}

function toRow(page: number, items: RawItem[]): Row | null {
  let marker: TF | undefined;
  const bodyParts: string[] = [];

  for (const item of items) {
    const trimmed = item.str.trim();
    if (item.x >= MARKER_MIN_X && (trimmed === "T" || trimmed === "F")) {
      marker = trimmed;
      continue;
    }
    // Keep whitespace-only runs as a separator, not as content.
    bodyParts.push(trimmed === "" ? " " : item.str);
  }

  let text = bodyParts.join("").replace(/\s+/g, " ").trim();

  // Defensive: some producers weld the marker onto the end of the body run.
  // pdf.js keeps them separate for the known source format, but a trailing
  // bare T/F is unambiguous here because no option text ends in one.
  if (marker === undefined) {
    const welded = text.match(/^(.*\S)\s+([TF])$/);
    if (welded) {
      text = welded[1];
      marker = welded[2] as TF;
    }
  }

  if (text === "" && marker === undefined) return null;
  return { page, y: items[0].y, text, marker };
}
