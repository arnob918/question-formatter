"use client";

import { useState } from "react";

interface DropzoneProps {
  onFiles: (files: File[]) => void;
  busy: boolean;
  error: string | null;
}

/** Shared so the "Add another PDF" label elsewhere can target the same input. */
export const FILE_INPUT_ID = "question-paper-input";

/**
 * Authorship line, in one place so the two screens that carry it cannot drift:
 * the empty state below, and the foot of the settings list - which is the
 * bottom of the sheet on a phone and the sidebar's footer on a desktop.
 */
export const MADE_BY = "Made by Arnob";

export function Dropzone({ onFiles, busy, error }: DropzoneProps) {
  const [dragging, setDragging] = useState(false);

  return (
    <div className="flex min-h-full flex-col items-center justify-center p-6 desktop:p-10">
      <div className="w-full max-w-md desktop:max-w-lg">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 desktop:text-3xl dark:text-white">
          Question Formatter
        </h1>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          Re-flow an exam PDF into fewer pages for cheaper printing. Same questions, same answers,
          much less paper. Everything happens on your device.
        </p>

        {/*
          A label wrapping the input, rather than a button calling input.click().
          Mobile browsers open the picker from the label's own native activation;
          several of them refuse to open it for a display:none input driven by
          script, which is why the input is only visually hidden.
        */}
        <label
          htmlFor={FILE_INPUT_ID}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const files = Array.from(e.dataTransfer.files);
            if (files.length > 0) onFiles(files);
          }}
          className={`mt-6 flex w-full cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-10 text-center transition-colors desktop:p-14 ${
            dragging
              ? "border-sky-500 bg-sky-50 dark:bg-sky-950/40"
              : "border-zinc-300 desktop:hover:border-zinc-400 dark:border-zinc-700 dark:desktop:hover:border-zinc-500"
          } ${
            busy
              ? "pointer-events-none opacity-60"
              : "active:bg-zinc-50 desktop:hover:bg-zinc-50 dark:active:bg-zinc-900 dark:desktop:hover:bg-zinc-900/60"
          }`}
        >
          <span className="text-base font-medium text-zinc-800 dark:text-zinc-100">
            {busy ? "Reading PDF…" : "Choose a question paper"}
          </span>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            <span className="desktop:hidden">Tap to browse, or drop PDFs here.</span>
            <span className="hidden desktop:inline">Click to browse, or drop PDFs here.</span>{" "}
            You can add several at once.
          </span>
        </label>

        <FileInput onFiles={onFiles} busy={busy} />

        {error && (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
            {error}
          </p>
        )}

        <p className="mt-8 text-center text-xs text-zinc-400 dark:text-zinc-500">{MADE_BY}</p>
      </div>
    </div>
  );
}

/**
 * The single file input for the whole app.
 *
 * `sr-only` keeps it out of sight while leaving it rendered and focusable, which
 * is what lets a label activate it on mobile. Files are passed through without
 * filtering on name or MIME type: pickers backed by cloud providers hand over
 * files with an empty `type` and sometimes no visible extension, so the content
 * itself is what gets validated, in parsePdf.
 */
export function FileInput({ onFiles, busy }: { onFiles: (files: File[]) => void; busy: boolean }) {
  return (
    <input
      id={FILE_INPUT_ID}
      type="file"
      accept="application/pdf,.pdf"
      multiple
      disabled={busy}
      className="sr-only"
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        // Let the same file be picked again after an error.
        e.target.value = "";
        if (files.length > 0) onFiles(files);
      }}
    />
  );
}
