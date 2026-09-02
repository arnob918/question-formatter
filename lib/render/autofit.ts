import {
  COLUMNS_MAX,
  COLUMNS_MIN,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  FONT_SIZE_STEP,
  clampColumns,
  type LoadedPaper,
  type Settings,
} from "../settings";
import { layout } from "./layout";

export interface AutofitResult {
  columns: number;
  fontSize: number;
  pageCount: number;
  /** False when no column count reaches the target even at the smallest size. */
  achieved: boolean;
  /** Layout passes spent. Diagnostic; the verification suite bounds it. */
  probes: number;
}

/**
 * Size below which a column count is only used as a last resort.
 *
 * Preferring few columns costs font size, and without a floor that trade has no
 * limit: one column would win at 5pt over three columns at 9pt. This is where
 * fontSizeLabel stops saying "Very small" and starts saying "Small".
 */
export const AUTOFIT_PREFERRED_MIN = 7;

const steps = Math.round((FONT_SIZE_MAX - FONT_SIZE_MIN) / FONT_SIZE_STEP);
const sizeAt = (i: number) => FONT_SIZE_MIN + i * FONT_SIZE_STEP;
const indexOfSize = (pt: number) => Math.round((pt - FONT_SIZE_MIN) / FONT_SIZE_STEP);

const PREFERRED_INDEX = indexOfSize(AUTOFIT_PREFERRED_MIN);

/**
 * Fewest columns that reach `targetPages`, then the largest size they allow.
 *
 * The two levers are not symmetric, and that is what shapes the search. Page
 * count only ever grows with font size, so one probe at a floor settles whether
 * a column count can reach the target at all, and a bisection finds the best
 * size once a column count has won. Column count has no such guarantee:
 * narrowing a column makes a tall question stop fitting a column whole, which
 * flips keepTogether from "break the column" to "split the question", so page
 * count can rise again as columns are added. The column scan is therefore
 * linear, deliberately - a bisection could step straight over the answer.
 *
 * Columns are tried at AUTOFIT_PREFERRED_MIN first and only re-tried below it
 * if nothing qualified, so a readable size is preferred to a narrow one, but a
 * reachable target is never reported as unreachable.
 */
export function autofit(
  papers: LoadedPaper[],
  settings: Settings,
  targetPages: number,
): AutofitResult {
  // The sweep asks for the same combination more than once: the floor probe
  // that qualified a column count is also the bisection's standing best, and
  // the fallback re-reads the row the scan already measured. Remembering keeps
  // every distinct combination to exactly one pass. FONT_SIZE_STEP is a
  // negative power of two, so sizeAt never drifts and the key stays stable.
  const seen = new Map<string, number>();
  let probes = 0;

  const pagesFor = (columns: number, fontSize: number) => {
    const key = `${columns}|${fontSize}`;
    const remembered = seen.get(key);
    if (remembered !== undefined) return remembered;

    probes += 1;
    const { pageCount } = layout(papers, { ...settings, columns, fontSize }, { measureOnly: true });
    seen.set(key, pageCount);
    return pageCount;
  };

  /** Fewest columns whose layout at `floorIndex` fits, or -1 if none does. */
  const firstColumnThatFits = (floorIndex: number) => {
    for (let columns = COLUMNS_MIN; columns <= COLUMNS_MAX; columns++) {
      if (pagesFor(columns, sizeAt(floorIndex)) <= targetPages) return columns;
    }
    return -1;
  };

  /** Largest size in [floorIndex, ceilingIndex] that still fits, given a fitting floor. */
  const largestSizeThatFits = (columns: number, floorIndex: number, ceilingIndex: number) => {
    let best = floorIndex;
    let low = floorIndex + 1;
    let high = ceilingIndex;

    while (low <= high) {
      const mid = (low + high) >> 1;
      if (pagesFor(columns, sizeAt(mid)) <= targetPages) {
        best = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    return sizeAt(best);
  };

  // Preferred: a size nobody has to squint at.
  const preferred = firstColumnThatFits(PREFERRED_INDEX);
  if (preferred !== -1) {
    const fontSize = largestSizeThatFits(preferred, PREFERRED_INDEX, steps);
    return {
      columns: preferred,
      fontSize,
      pageCount: pagesFor(preferred, fontSize),
      achieved: true,
      probes,
    };
  }

  // Nothing clears the preferred floor, so the choice is small type or failure.
  // The bisection stops below the floor already ruled out.
  const reluctant = firstColumnThatFits(0);
  if (reluctant !== -1) {
    const fontSize = largestSizeThatFits(reluctant, 0, PREFERRED_INDEX - 1);
    return {
      columns: reluctant,
      fontSize,
      pageCount: pagesFor(reluctant, fontSize),
      achieved: true,
      probes,
    };
  }

  // Unreachable: apply whatever gets closest and let the caller say so. Page
  // count only falls as the size shrinks, so the whole grid's minimum is on the
  // smallest-size row the scan just measured. A tie goes to the column count
  // the user already has, so a hopeless target never reshuffles for no gain.
  const smallest = sizeAt(0);
  let columns = clampColumns(settings.columns);
  let pageCount = pagesFor(columns, smallest);

  for (let candidate = COLUMNS_MIN; candidate <= COLUMNS_MAX; candidate++) {
    const pages = pagesFor(candidate, smallest);
    if (pages < pageCount) {
      columns = candidate;
      pageCount = pages;
    }
  }

  return { columns, fontSize: smallest, pageCount, achieved: false, probes };
}
