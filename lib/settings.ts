import type { Paper, ProseBlock, Question, Run } from "./types";

export type OptionLayout = "lines" | "runon";
export type PaperSize = "a4" | "letter";
export type MarginSize = "narrow" | "normal" | "wide";
export type FontFamily = "helvetica" | "times";

/** Global appearance. Persisted; deliberately holds nothing file-specific. */
export interface Settings {
  showCentre: boolean;
  showExam: boolean;
  showCourse: boolean;
  showBatch: boolean;
  showYear: boolean;
  customTitle: string;

  columns: number;
  fontSize: number;
  lineSpacing: number;
  optionLayout: OptionLayout;
  dividers: boolean;
  keepTogether: boolean;

  paper: PaperSize;
  margin: MarginSize;
  fontFamily: FontFamily;

  showPaperHeadings: boolean;
  continuousNumbering: boolean;
  /** Merged papers run on from one another instead of each starting a page. */
  continuousFlow: boolean;

  /** Original pages per output sheet in tile mode. */
  nUp: number;
  /** Draw a hairline frame around each tile, which helps at 6-up and beyond. */
  tileBorder: boolean;

  targetPages: number;
}

/** Per-file content selection. Not persisted — it belongs to the upload. */
export interface PaperFilter {
  from: number;
  to: number;
  includeTf: boolean;
  includeMcq: boolean;
  /** Questions with no options at all, e.g. "Q 1: Define frame with diagram." */
  includeOpen: boolean;
}

export interface LoadedPaper extends Paper {
  filter: PaperFilter;
}

export const FONT_SIZE_MIN = 5;
export const FONT_SIZE_MAX = 11;
export const FONT_SIZE_STEP = 0.25;

export const COLUMNS_MIN = 1;
export const COLUMNS_MAX = 5;

/**
 * One declaration of the column ladder, so the slider the user drags, the range
 * autofit searches and the clamp the layout engine applies cannot drift apart.
 */
export function clampColumns(columns: number): number {
  return Math.max(COLUMNS_MIN, Math.min(COLUMNS_MAX, Math.round(columns)));
}

export const PAGE_SIZES: Record<PaperSize, { width: number; height: number; label: string }> = {
  a4: { width: 595.28, height: 841.89, label: "A4" },
  letter: { width: 612, height: 792, label: "Letter" },
};

export const MARGINS: Record<MarginSize, number> = { narrow: 18, normal: 32, wide: 48 };

export const DEFAULT_SETTINGS: Settings = {
  showCentre: false,
  showExam: false,
  showCourse: false,
  showBatch: false,
  showYear: false,
  customTitle: "",

  columns: 2,
  fontSize: 7.5,
  lineSpacing: 1.15,
  optionLayout: "lines",
  dividers: true,
  keepTogether: true,

  paper: "a4",
  margin: "narrow",
  fontFamily: "helvetica",

  showPaperHeadings: true,
  continuousNumbering: false,
  continuousFlow: true,

  nUp: 4,
  tileBorder: true,

  targetPages: 2,
};

/** Human label for a font size, so the slider reads as the user described it. */
export function fontSizeLabel(pt: number): string {
  if (pt < 6) return "Tiny";
  if (pt < 7) return "Very small";
  if (pt < 8.5) return "Small";
  if (pt < 10) return "Compact";
  return "Medium";
}

export function defaultFilter(paper: Paper): PaperFilter {
  const numbers = paper.questions.map((q) => q.number);
  return {
    from: numbers.length > 0 ? Math.min(...numbers) : 1,
    to: numbers.length > 0 ? Math.max(...numbers) : 1,
    includeTf: true,
    includeMcq: true,
    includeOpen: true,
  };
}

function kindIncluded(kind: Question["kind"], filter: PaperFilter): boolean {
  if (kind === "tf") return filter.includeTf;
  if (kind === "mcq") return filter.includeMcq;
  return filter.includeOpen;
}

/** Runs the user has left in a mode that produces re-flowed text. */
export function textRuns(paper: LoadedPaper): Run[] {
  return paper.runs.filter((r) => r.mode === "questions" || r.mode === "prose");
}

/** Questions of one paper after its filter and its runs are applied. */
export function filteredQuestions(paper: LoadedPaper): Question[] {
  const runs = paper.runs.filter((r) => r.mode === "questions");
  return paper.questions.filter(
    (q) =>
      q.number >= paper.filter.from &&
      q.number <= paper.filter.to &&
      kindIncluded(q.kind, paper.filter) &&
      // A paper with no runs at all (nothing classified) still shows its
      // questions; otherwise the question must fall inside a questions run.
      (paper.runs.length === 0 || runs.some((r) => q.page >= r.from && q.page <= r.to)),
  );
}

/**
 * The heading that introduces one paper inside a merged document.
 *
 * Both the layout engine and the assembler build sections, and both need this
 * rule; one definition is what stops them drifting apart. The paper's own exam
 * title says more than the file it arrived in, so it wins when the parse found
 * one.
 */
export function sectionHeading(
  paper: LoadedPaper,
  settings: Settings,
  paperCount: number,
): string | undefined {
  if (!settings.showPaperHeadings || paperCount < 2) return undefined;
  return paper.header.exam?.trim() || paper.name;
}

/** Prose blocks of one paper that fall inside a run left in prose mode. */
export function filteredProse(paper: LoadedPaper): ProseBlock[] {
  const runs = paper.runs.filter((r) => r.mode === "prose");
  if (runs.length === 0) return [];
  return paper.prose.filter((b) => runs.some((r) => b.page >= r.from && b.page <= r.to));
}

const STORAGE_KEY = "question-formatter:settings:v1";

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    // Merge over defaults so a stored older shape cannot drop new keys.
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or blocked storage: the app works fine without persistence.
  }
}
