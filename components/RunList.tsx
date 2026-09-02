"use client";

import { filteredQuestions, type LoadedPaper } from "../lib/settings";
import type { RunMode } from "../lib/types";

interface RunListProps {
  paper: LoadedPaper;
  showName: boolean;
  onRunChange: (paperId: string, index: number, mode: RunMode) => void;
}

const MODE_LABELS: Array<{ value: RunMode; label: string }> = [
  { value: "questions", label: "Questions" },
  { value: "prose", label: "Notes / prose" },
  { value: "tile", label: "Tile pages" },
  { value: "skip", label: "Leave out" },
];

const MODE_HINTS: Record<RunMode, string> = {
  questions: "Re-flowed as numbered questions",
  prose: "Re-flowed as paragraphs",
  tile: "Original pages shrunk onto fewer sheets",
  skip: "Not included in the output",
};

/**
 * Per-file list of detected page ranges with an override for each.
 *
 * Detection is only a proposal, so every run says what it decided and can be
 * changed. This is the escape hatch for an unfamiliar document: nothing needs
 * to be re-parsed, only re-rendered.
 */
export function RunList({ paper, showName, onRunChange }: RunListProps) {
  if (paper.runs.length === 0) return null;

  const questionsByPage = new Map<number, number>();
  for (const question of filteredQuestions(paper)) {
    questionsByPage.set(question.page, (questionsByPage.get(question.page) ?? 0) + 1);
  }

  return (
    <div className="space-y-2">
      {showName && (
        <div className="truncate text-sm font-medium text-zinc-700 dark:text-zinc-200">
          {paper.name}
        </div>
      )}

      {paper.runs.map((run, index) => {
        const pages = run.to - run.from + 1;
        let questions = 0;
        for (let p = run.from; p <= run.to; p++) questions += questionsByPage.get(p) ?? 0;

        return (
          <div
            key={`${run.from}-${run.to}`}
            className="rounded-lg border border-zinc-200 p-2 dark:border-zinc-700"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-zinc-700 dark:text-zinc-200">
                {run.from === run.to ? `Page ${run.from}` : `Pages ${run.from}–${run.to}`}
                <span className="ml-1 text-xs text-zinc-400">
                  ({pages} page{pages === 1 ? "" : "s"}
                  {run.mode === "questions" && questions > 0 ? `, ${questions} q` : ""})
                </span>
              </span>
              {run.mode === run.detected && (
                <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                  auto
                </span>
              )}
            </div>

            <select
              value={run.mode}
              onChange={(e) => onRunChange(paper.id, index, e.target.value as RunMode)}
              aria-label={`Mode for pages ${run.from} to ${run.to}`}
              className="mt-2 h-11 w-full rounded-lg border border-zinc-300 bg-transparent px-2 text-sm mouse:mt-1.5 mouse:h-9 mouse:rounded-md desktop:cursor-pointer desktop:hover:border-zinc-400 dark:border-zinc-600 dark:desktop:hover:border-zinc-500"
            >
              {MODE_LABELS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">{MODE_HINTS[run.mode]}</p>
          </div>
        );
      })}
    </div>
  );
}
