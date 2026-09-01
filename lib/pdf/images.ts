"use client";

import type { ImageBlock } from "../types";

/** A figure lifted from a page, and where it sat relative to the text. */
export interface Figure {
  page: number;
  /**
   * Baseline y of the text row this figure follows, in PDF space.
   * `Infinity` when the figure precedes all text on the page.
   */
  afterY: number;
  block: ImageBlock;
}

/** Baseline positions needed to find the gaps between text. */
export interface TextLine {
  y: number;
  size: number;
}

/** Render scale for cropping; ~100dpi is enough for a diagram in a column. */
const RENDER_SCALE = 1.4;
/** A gap must be at least this tall (points) to plausibly hold a figure. */
const MIN_GAP_PT = 26;
/** ...and this many times the text's own line pitch. */
const MIN_GAP_PITCH_RATIO = 2.2;
/** Widest stored figure in pixels; larger crops are scaled down. */
const MAX_FIGURE_WIDTH = 900;
/** Fraction of non-white pixels above which a crop counts as content. */
const INK_THRESHOLD = 0.004;
const MAX_FIGURES_PER_PAGE = 8;

interface PdfPageLike {
  getViewport(params: { scale: number }): { width: number; height: number };
  render(params: Record<string, unknown>): { promise: Promise<void>; cancel: () => void };
}

/**
 * Extract figures from a page by cropping the vertical gaps between its text.
 *
 * Reading placements out of the operator list means tracking the transform
 * stack and coping with soft masks, image masks and page rotation. Cropping a
 * rendered page instead needs none of that: whatever the source did to draw the
 * figure, the pixels are already correct. Gaps that turn out to be blank are
 * discarded, so a page with no figures yields nothing.
 */
export async function extractFigures(
  page: PdfPageLike,
  pageNumber: number,
  lines: TextLine[],
): Promise<Figure[]> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: RENDER_SCALE });

  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return [];

  // A white ground, so a transparent page does not read as ink.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: context, viewport }).promise;

  const sorted = [...lines].sort((a, b) => b.y - a.y);
  const pitch = medianPitch(sorted);
  const minGap = Math.max(MIN_GAP_PT, pitch * MIN_GAP_PITCH_RATIO);

  const bands: Array<{ afterY: number; top: number; bottom: number }> = [];
  const pageHeight = base.height;

  // Above the first line.
  if (sorted.length > 0) {
    const first = sorted[0];
    const high = pageHeight;
    const low = first.y + first.size;
    if (high - low >= minGap) bands.push({ afterY: Number.POSITIVE_INFINITY, top: low, bottom: high });
  } else {
    bands.push({ afterY: Number.POSITIVE_INFINITY, top: 0, bottom: pageHeight });
  }

  // Between consecutive lines.
  for (let i = 0; i < sorted.length - 1; i++) {
    const upper = sorted[i];
    const lower = sorted[i + 1];
    const high = upper.y - upper.size * 0.3;
    const low = lower.y + lower.size;
    if (high - low >= minGap) bands.push({ afterY: upper.y, top: low, bottom: high });
  }

  // Below the last line.
  if (sorted.length > 0) {
    const last = sorted[sorted.length - 1];
    const high = last.y - last.size * 0.3;
    if (high >= minGap) bands.push({ afterY: last.y, top: 0, bottom: high });
  }

  const figures: Figure[] = [];
  for (const band of bands) {
    if (figures.length >= MAX_FIGURES_PER_PAGE) break;
    // PDF space has y increasing upward; canvas has it increasing downward.
    const top = Math.max(0, Math.floor((pageHeight - band.bottom) * RENDER_SCALE));
    const bottom = Math.min(canvas.height, Math.ceil((pageHeight - band.top) * RENDER_SCALE));
    const height = bottom - top;
    if (height < 8) continue;

    const crop = cropIfInked(canvas, context, top, height);
    if (crop) figures.push({ page: pageNumber, afterY: band.afterY, block: crop });
  }

  return figures;
}

function cropIfInked(
  source: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  top: number,
  height: number,
): ImageBlock | null {
  const width = source.width;
  const data = context.getImageData(0, top, width, height).data;

  let inked = 0;
  let sampled = 0;
  // Sample on a grid; reading every pixel of a full-page band is wasteful.
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < width; x += 3) {
      const i = (y * width + x) * 4;
      sampled += 1;
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) inked += 1;
    }
  }
  if (sampled === 0 || inked / sampled < INK_THRESHOLD) return null;

  const scale = Math.min(1, MAX_FIGURE_WIDTH / width);
  const outWidth = Math.max(1, Math.round(width * scale));
  const outHeight = Math.max(1, Math.round(height * scale));

  const out = document.createElement("canvas");
  out.width = outWidth;
  out.height = outHeight;
  const outContext = out.getContext("2d");
  if (!outContext) return null;
  outContext.fillStyle = "#ffffff";
  outContext.fillRect(0, 0, outWidth, outHeight);
  outContext.drawImage(source, 0, top, width, height, 0, 0, outWidth, outHeight);

  return {
    dataUrl: out.toDataURL("image/jpeg", 0.75),
    width: outWidth,
    height: outHeight,
    // The crop was taken from a page rendered at RENDER_SCALE, so dividing by
    // it recovers the size the figure had on the original page.
    ptWidth: width / RENDER_SCALE,
    ptHeight: height / RENDER_SCALE,
  };
}

function medianPitch(sorted: TextLine[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i - 1].y - sorted[i].y;
    if (gap > 0 && gap < 100) gaps.push(gap);
  }
  if (gaps.length === 0) return 12;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}
