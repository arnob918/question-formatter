import { FONT_SIZE_MAX, FONT_SIZE_MIN, FONT_SIZE_STEP, type LoadedPaper, type Settings } from "../settings";
import { layout } from "./layout";

export interface AutofitResult {
  fontSize: number;
  pageCount: number;
  /** False when even the smallest size overflows the target. */
  achieved: boolean;
}

const steps = Math.round((FONT_SIZE_MAX - FONT_SIZE_MIN) / FONT_SIZE_STEP);
const sizeAt = (i: number) => FONT_SIZE_MIN + i * FONT_SIZE_STEP;

/**
 * Largest font size whose layout still fits `targetPages`.
 *
 * Page count is monotonically non-increasing as the font shrinks, so a binary
 * search over the size ladder is valid. Each probe is a full layout pass,
 * which is a few milliseconds for a typical paper.
 */
export function autofit(papers: LoadedPaper[], settings: Settings, targetPages: number): AutofitResult {
  const pagesFor = (fontSize: number) =>
    layout(papers, { ...settings, fontSize }, { measureOnly: true }).pageCount;

  let low = 0;
  let high = steps;
  let best = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (pagesFor(sizeAt(mid)) <= targetPages) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (best === -1) {
    // Target unreachable: fall back to the smallest size and report honestly.
    const fontSize = sizeAt(0);
    return { fontSize, pageCount: pagesFor(fontSize), achieved: false };
  }

  const fontSize = sizeAt(best);
  return { fontSize, pageCount: pagesFor(fontSize), achieved: true };
}
