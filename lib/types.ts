/** Domain types shared by the parser, the layout engine and the UI. */

export type TF = "T" | "F";

export interface Option {
  /** "a" .. "e", or a roman numeral, lowercased. */
  letter: string;
  text: string;
  /** Present on true/false questions only. */
  tf?: TF;
}

/**
 * An image lifted from the source and re-placed in the output.
 *
 * Held as a data URL so the layout engine stays a pure function with no DOM
 * dependency: extraction happens in the browser during parsing.
 */
export interface ImageBlock {
  dataUrl: string;
  /** Stored pixel size, which gives the aspect ratio. */
  width: number;
  height: number;
  /**
   * Size in points as the figure appeared in the source. Enlarging a figure
   * beyond this only makes it blurry and eats the page, so it is the ceiling.
   */
  ptWidth: number;
  ptHeight: number;
}

/** `open` questions have no options at all, only a stem. */
export type QuestionKind = "tf" | "mcq" | "open";

export interface Question {
  /** Number as printed in the source, e.g. 1 for "(1 of 50 )". */
  number: number;
  stem: string;
  options: Option[];
  /** Uppercase letter for single-best-answer questions, e.g. "C". */
  mcqAnswer?: string;
  kind: QuestionKind;
  /** Figures belonging to this question, in source order. */
  images?: ImageBlock[];
  /** Source page the question started on, so page-range filters can apply. */
  page: number;
}

/** A run of body text with no question structure. */
export interface ProseBlock {
  kind: "heading" | "paragraph";
  text: string;
  images?: ImageBlock[];
  page: number;
}

/**
 * The masthead block at the top of the first page. Every field is optional: a
 * paper may omit any of them, and the user chooses which ones to reprint.
 */
export interface HeaderFields {
  /** Un-labelled lines above the first "Xxx:" label (centre name, tagline). */
  centre: string[];
  exam?: string;
  course?: string;
  batch?: string;
  year?: string;
}

/** How a range of source pages is turned into output. */
export type RunMode = "questions" | "prose" | "tile" | "skip";

/**
 * A contiguous range of source pages handled as a unit. Classification
 * proposes these; the user can override any run's mode.
 */
export interface Run {
  /** 1-based, inclusive. */
  from: number;
  to: number;
  mode: RunMode;
  /** The mode classification proposed, kept so the UI can show "auto". */
  detected: RunMode;
}

export interface Paper {
  id: string;
  /** Source filename, used as a fallback heading when several papers merge. */
  name: string;
  header: HeaderFields;
  questions: Question[];
  prose: ProseBlock[];
  runs: Run[];
  /** Pages the paper occupied in its original form, for the savings readout. */
  sourcePageCount: number;
  /**
   * The original file bytes, needed to embed pages for N-up tiling. Kept
   * because pdf.js takes ownership of any buffer handed to it.
   */
  source: Uint8Array;
}
