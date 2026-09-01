"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Dropzone, FileInput } from "../components/Dropzone";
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
import { assemble } from "../lib/render/assemble";
import type { RunMode } from "../lib/types";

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
  const [parts, setParts] = useState<Array<{ kind: "text" | "tile"; pages: number }>>([]);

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

  const updateRun = useCallback((paperId: string, index: number, mode: RunMode) => {
    setPapers((prev) =>
      prev.map((paper) =>
        paper.id === paperId
          ? { ...paper, runs: paper.runs.map((run, i) => (i === index ? { ...run, mode } : run)) }
          : paper,
      ),
    );
    setAutofitNote(null);
  }, []);

  // --- Preview generation ---------------------------------------------------
  const [preview, setPreview] = useState<{ bytes: Uint8Array; pages: number } | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (papers.length === 0) {
      setPreview(null);
      setParts([]);
      return;
    }
    setStale(true);
    let cancelled = false;

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await assemble(papers, settings);
          if (cancelled) return;
          setPreview({ bytes: result.bytes, pages: result.pageCount });
          setParts(result.parts);
        } catch {
          if (!cancelled) setError("The document could not be built. Try a different mode.");
        } finally {
          if (!cancelled) setStale(false);
        }
      })();
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [papers, settings]);

  const questionCount = useMemo(
    () => papers.reduce((sum, p) => sum + filteredQuestions(p).length, 0),
    [papers],
  );

  const runAutofit = useCallback(() => {
    if (papers.length === 0) return;

    // Tiled pages are a fixed cost: no font size changes how many sheets the
    // embedded originals need, so they come out of the budget first.
    const tilePages = parts.filter((p) => p.kind === "tile").reduce((sum, p) => sum + p.pages, 0);
    const textBudget = settings.targetPages - tilePages;

    if (textBudget < 1) {
      setAutofitNote(
        `Tiled pages alone need ${tilePages}. Raise the target, or fit more originals per sheet.`,
      );
      return;
    }

    const result = autofit(papers, settings, textBudget);
    setSettings((prev) => ({ ...prev, fontSize: result.fontSize }));
    setAutofitNote(
      result.achieved
        ? `${result.fontSize}pt is the largest that fits${tilePages > 0 ? ` (${textBudget} for text + ${tilePages} tiled)` : ""}.`
        : `Even ${result.fontSize}pt needs ${result.pageCount + tilePages} pages. Try more columns, run-on options, or narrower margins.`,
    );
  }, [papers, settings, parts]);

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
    setParts([]);
    setSourcePages(0);
    setError(null);
    setAutofitNote(null);
  }, []);

  const paper = PAGE_SIZES[settings.paper];
  const aspect = paper.width / paper.height;

  const tilePages = parts.filter((p) => p.kind === "tile").reduce((sum, p) => sum + p.pages, 0);
  const summary =
    questionCount > 0
      ? `${questionCount} question${questionCount === 1 ? "" : "s"}${tilePages > 0 ? ` · ${tilePages} tiled` : ""}`
      : tilePages > 0
        ? `${tilePages} tiled page${tilePages === 1 ? "" : "s"}`
        : "re-flowed text";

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
            {summary}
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
        onRunChange={updateRun}
        onAutofit={runAutofit}
        autofitNote={autofitNote}
        detent={detent}
        onDetentChange={setDetent}
        onHeightChange={setSheetHeight}
        onReset={reset}
      />

      <FileInput onFiles={(files) => void addFiles(files)} busy={busy} />
    </main>
  );
}
