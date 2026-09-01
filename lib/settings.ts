import type { Paper } from "./types";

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

  targetPages: number;
}

/** Per-file content selection. Not persisted — it belongs to the upload. */
export interface PaperFilter {
  from: number;
  to: number;
  includeTf: boolean;
  includeMcq: boolean;
}

export interface LoadedPaper extends Paper {
  filter: PaperFilter;
}

export const FONT_SIZE_MIN = 5;
export const FONT_SIZE_MAX = 11;
export const FONT_SIZE_STEP = 0.25;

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
    from: Math.min(...numbers),
    to: Math.max(...numbers),
    includeTf: true,
    includeMcq: true,
  };
}

/** Questions of one paper after its filter is applied. */
export function filteredQuestions(paper: LoadedPaper) {
  return paper.questions.filter(
    (q) =>
      q.number >= paper.filter.from &&
      q.number <= paper.filter.to &&
      (q.kind === "tf" ? paper.filter.includeTf : paper.filter.includeMcq),
  );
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
