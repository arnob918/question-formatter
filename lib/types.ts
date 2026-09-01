/** Domain types shared by the parser, the layout engine and the UI. */

export type TF = "T" | "F";

export interface Option {
  /** "a" .. "e" */
  letter: string;
  text: string;
  /** Present on true/false questions only. */
  tf?: TF;
}

export type QuestionKind = "tf" | "mcq";

export interface Question {
  /** Number as printed in the source, e.g. 1 for "(1 of 50 )". */
  number: number;
  stem: string;
  options: Option[];
  /** Uppercase letter for single-best-answer questions, e.g. "C". */
  mcqAnswer?: string;
  kind: QuestionKind;
}

/**
 * The masthead block at the top of page 1. Every field is optional: a paper
 * may omit any of them, and the user chooses which ones to reprint.
 */
export interface HeaderFields {
  /** Un-labelled lines above the first "Xxx:" label (centre name, tagline). */
  centre: string[];
  exam?: string;
  course?: string;
  batch?: string;
  year?: string;
}

export interface Paper {
  id: string;
  /** Source filename, used as a fallback heading when several papers merge. */
  name: string;
  header: HeaderFields;
  questions: Question[];
  /** Pages the paper occupied in its original form, for the savings readout. */
  sourcePageCount: number;
}
