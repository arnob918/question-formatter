"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dropzone } from "../components/Dropzone";
import { PreviewPane } from "../components/PreviewPane";
import { SettingsSheet, type Detent } from "../components/SettingsSheet";
import { ParseError, parsePdf } from "../lib/pdf/parse";
import {
  DEFAULT_SETTINGS,
  PAGE_SIZES,
  defaultFilter,
  filteredQuestions,
  loadSettings,
  saveSettings,
  type LoadedPaper,
  type PaperFilter,
  type Settings,
} from "../lib/settings";
import { autofit } from "../lib/render/autofit";
import { layout } from "../lib/render/layout";

/** Settings changes are coalesced so dragging a slider stays smooth. */
const PREVIEW_DEBOUNCE_MS = 150;
const ZOOM_STEPS = [1, 1.75, 2.5];

export default function Page() {
  const [papers, setPapers] = useState<LoadedPaper[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detent, setDetent] = useState<Detent>("peek");
  const [sheetHeight, setSheetHeight] = useState(208);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [autofitNote, setAutofitNote] = useState<string | null>(null);
  const [sourcePages, setSourcePages] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Restore persisted settings after mount so the server-rendered markup and
  // the first client render agree.
  useEffect(() => setSettings(loadSettings()), []);
  useEffect(() => saveSettings(settings), [settings]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    setAutofitNote(null);
  }, []);

  const addFiles = useCallback(async (files: File[]) => {
    setBusy(true);
    setError(null);
    const added: LoadedPaper[] = [];
    const failures: string[] = [];

    for (const file of files) {
      try {
        const paper = await parsePdf(file);
        added.push({ ...paper, filter: defaultFilter(paper) });
      } catch (cause) {
        failures.push(
          cause instanceof ParseError ? cause.message : `"${file.name}" could not be read.`,
        );
      }
    }

    if (added.length > 0) {
      setPapers((prev) => [...prev, ...added]);
      setSourcePages((prev) => prev + added.reduce((s, p) => s + p.sourcePageCount, 0));
    }
    setError(failures.length > 0 ? failures.join(" ") : null);
    setBusy(false);
  }, []);

  const updateFilter = useCallback((paperId: string, patch: Partial<PaperFilter>) => {
    setPapers((prev) =>
      prev.map((p) => (p.id === paperId ? { ...p, filter: { ...p.filter, ...patch } } : p)),
    );
    setAutofitNote(null);
  }, []);

  // --- Preview generation ---------------------------------------------------
  const [preview, setPreview] = useState<{ bytes: Uint8Array; pages: number } | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (papers.length === 0) {
      setPreview(null);
      return;
    }
    setStale(true);
    const timer = setTimeout(() => {
      const result = layout(papers, settings);
      const bytes = new Uint8Array(result.doc.output("arraybuffer") as ArrayBuffer);
      setPreview({ bytes, pages: result.pageCount });
      setStale(false);
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [papers, settings]);

  const questionCount = useMemo(
    () => papers.reduce((sum, p) => sum + filteredQuestions(p).length, 0),
    [papers],
  );

  const runAutofit = useCallback(() => {
    if (papers.length === 0) return;
    const result = autofit(papers, settings, settings.targetPages);
    setSettings((prev) => ({ ...prev, fontSize: result.fontSize }));
    setAutofitNote(
      result.achieved
        ? `Largest size that fits ${settings.targetPages} page${settings.targetPages === 1 ? "" : "s"}: ${result.fontSize}pt.`
        : `Even ${result.fontSize}pt needs ${result.pageCount} pages. Try more columns, run-on options, or narrower margins.`,
    );
  }, [papers, settings]);

  const download = useCallback(() => {
    if (!preview) return;
    const blob = new Blob([preview.bytes as BlobPart], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${papers[0]?.name ?? "questions"} (${preview.pages}p).pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Revoke on the next tick so Safari has started the download first.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }, [preview, papers]);

  const reset = useCallback(() => {
    setPapers([]);
    setPreview(null);
    setSourcePages(0);
    setError(null);
    setAutofitNote(null);
  }, []);

  const paper = PAGE_SIZES[settings.paper];
  const aspect = paper.width / paper.height;

  if (papers.length === 0) {
    return (
      <main className="flex-1">
        <Dropzone onFiles={(files) => void addFiles(files)} busy={busy} error={error} />
      </main>
    );
  }

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-zinc-100 dark:bg-zinc-950">
      <header className="z-20 flex shrink-0 items-center gap-3 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-semibold tabular-nums text-zinc-900 dark:text-white">
              {sourcePages > 0 ? `${sourcePages} → ${preview?.pages ?? "…"}` : (preview?.pages ?? "…")}
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">pages</span>
          </div>
          <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
            {questionCount} question{questionCount === 1 ? "" : "s"}
            {papers.length > 1 ? ` · ${papers.length} papers` : ` · ${papers[0].name}`}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setZoomIndex((i) => (i + 1) % ZOOM_STEPS.length)}
          aria-label="Change preview zoom"
          className="h-10 rounded-lg border border-zinc-300 px-3 text-sm font-medium tabular-nums dark:border-zinc-600"
        >
          {ZOOM_STEPS[zoomIndex]}×
        </button>

        <button
          type="button"
          onClick={download}
          disabled={!preview || stale}
          className="h-10 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white disabled:opacity-50 active:bg-sky-700"
        >
          Download
        </button>
      </header>

      <div
        className="min-h-0 flex-1 overflow-auto"
        style={{ paddingBottom: sheetHeight }}
      >
        <PreviewPane
          bytes={preview?.bytes ?? null}
          aspect={aspect}
          zoom={ZOOM_STEPS[zoomIndex]}
          stale={stale}
        />
      </div>

      {error && (
        <button
          type="button"
          onClick={() => setError(null)}
          className="fixed inset-x-3 top-16 z-40 rounded-lg bg-red-600 p-3 text-left text-sm text-white shadow-lg"
        >
          {error}
          <span className="mt-1 block text-xs opacity-70">Tap to dismiss</span>
        </button>
      )}

      <SettingsSheet
        settings={settings}
        onChange={updateSettings}
        papers={papers}
        onFilterChange={updateFilter}
        onAutofit={runAutofit}
        autofitNote={autofitNote}
        detent={detent}
        onDetentChange={setDetent}
        onHeightChange={setSheetHeight}
        onAddFiles={() => fileInputRef.current?.click()}
        onReset={reset}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length > 0) void addFiles(files);
        }}
      />
    </main>
  );
}
