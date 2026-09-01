"use client";

import { useRef, useState } from "react";

interface DropzoneProps {
  onFiles: (files: File[]) => void;
  busy: boolean;
  error: string | null;
}

export function Dropzone({ onFiles, busy, error }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const accept = (list: FileList | null) => {
    if (!list) return;
    const pdfs = Array.from(list).filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (pdfs.length > 0) onFiles(pdfs);
  };

  return (
    <div className="flex min-h-full flex-col items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">
          Question Formatter
        </h1>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          Re-flow an exam PDF into fewer pages for cheaper printing. Same questions, same answers,
          much less paper. Everything happens on your device.
        </p>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            accept(e.dataTransfer.files);
          }}
          disabled={busy}
          className={`mt-6 flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
            dragging
              ? "border-sky-500 bg-sky-50 dark:bg-sky-950/40"
              : "border-zinc-300 dark:border-zinc-700"
          } ${busy ? "opacity-60" : "active:bg-zinc-50 dark:active:bg-zinc-900"}`}
        >
          <span className="text-base font-medium text-zinc-800 dark:text-zinc-100">
            {busy ? "Reading PDF…" : "Choose a question paper"}
          </span>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Tap to browse, or drop PDFs here. You can add several at once.
          </span>
        </button>

        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            accept(e.target.files);
            e.target.value = "";
          }}
        />

        {error && (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
