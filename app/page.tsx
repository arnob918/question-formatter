"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Dropzone, FileInput } from "../components/Dropzone";
import { PreviewPane } from "../components/PreviewPane";
import { SettingsSheet, type Detent } from "../components/SettingsSheet";
import { ParseError, parsePdf } from "../lib/pdf/parse";
import {
  DEFAULT_SETTINGS,
  PAGE_SIZES,
  clampColumns,
  defaultFilter,
  filteredQuestions,
  loadSettings,
  saveSettings,
  type LoadedPaper,
  type PaperFilter,
  type Settings,
} from "../lib/settings";
import { AUTOFIT_PREFERRED_MIN, autofit } from "../lib/render/autofit";
import { assemble } from "../lib/render/assemble";
import { DESKTOP_QUERY, useMediaQuery } from "../lib/useMediaQuery";
import type { RunMode } from "../lib/types";

/** Settings changes are coalesced so dragging a slider stays smooth. */
const PREVIEW_DEBOUNCE_MS = 150;

/**
 * Zoom means different things in the two layouts, so the ladders are separate
 * and so are their indices.
 *
 * On a phone it is a fraction of the viewport width. On a desktop the page has
 * an absolute size, so 100% is a readable page rather than a monitor-wide one.
 * Sharing one index would index past the end of the shorter ladder when a
 * window crosses the breakpoint, which produces a NaN page width and a
 * zero-pixel canvas; clamping instead would silently move the user's zoom.
 */
const MOBILE_ZOOM_STEPS = [1, 1.75, 2.5];
const DESKTOP_ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2];
/** Index of 100% in DESKTOP_ZOOM_STEPS. */
const DESKTOP_DEFAULT_ZOOM = 2;

export default function Page() {
  const [papers, setPapers] = useState<LoadedPaper[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detent, setDetent] = useState<Detent>("peek");
  const [sheetHeight, setSheetHeight] = useState(208);
  const [mobileZoomIndex, setMobileZoomIndex] = useState(0);
  const [desktopZoomIndex, setDesktopZoomIndex] = useState(DESKTOP_DEFAULT_ZOOM);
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

    // An empty selection lays out as one page at every setting, which the search
    // would read as a trivial win at one column and the largest size - and then
    // move both sliders for a document with nothing in it.
    if (!parts.some((part) => part.kind === "text")) {
      setAutofitNote("Nothing to re-flow, so there is nothing to fit.");
      return;
    }

    // Tiled pages are a fixed cost: neither font size nor columns change how
    // many sheets the embedded originals need, so they come out of the budget
    // first.
    const tilePages = parts.filter((p) => p.kind === "tile").reduce((sum, p) => sum + p.pages, 0);
    const textBudget = settings.targetPages - tilePages;

    if (textBudget < 1) {
      setAutofitNote(
        `Tiled pages alone need ${tilePages}. Raise the target, or fit more originals per sheet.`,
      );
      return;
    }

    const result = autofit(papers, settings, textBudget);
    // setSettings rather than updateSettings: updateSettings clears the note
    // this is about to write, so everything autofit changes goes in one call.
    setSettings((prev) => ({ ...prev, columns: result.columns, fontSize: result.fontSize }));

    // A slider that moves on its own has to be accounted for - but only when it
    // actually moved. Compare against the clamped value, so a stored column
    // count the slider cannot show cannot produce a note about a phantom move.
    const moved = result.columns !== clampColumns(settings.columns);
    const columnLabel = `${result.columns} column${result.columns === 1 ? "" : "s"}`;
    const split = tilePages > 0 ? ` (${textBudget} for text + ${tilePages} tiled)` : "";

    if (!result.achieved) {
      setAutofitNote(
        `Even ${columnLabel} at ${result.fontSize}pt needs ${result.pageCount + tilePages} pages. ` +
          `Try run-on options, narrower margins, or a shorter range of questions.`,
      );
      return;
    }

    // Below the preferred floor the size is the surprising part, above it the
    // column move is; either way the note names whatever the user did not ask for.
    if (result.fontSize < AUTOFIT_PREFERRED_MIN) {
      setAutofitNote(
        moved
          ? `Only ${columnLabel} at ${result.fontSize}pt fits${split} — small, but nothing wider gets there.`
          : `${result.fontSize}pt fits${split}, but nothing larger does.`,
      );
      return;
    }

    setAutofitNote(
      moved
        ? `Moved to ${columnLabel} — ${result.fontSize}pt is the largest that fits there${split}.`
        : `${result.fontSize}pt is the largest that fits${split}.`,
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

  // Only the preview's arithmetic needs to know this in JS - a canvas backing
  // store is a number, not a class. Everything else branches in CSS, so nothing
  // here unmounts when a window crosses the breakpoint.
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const zoom = desktop ? DESKTOP_ZOOM_STEPS[desktopZoomIndex] : MOBILE_ZOOM_STEPS[mobileZoomIndex];
  const zoomPercent = `${Math.round(DESKTOP_ZOOM_STEPS[desktopZoomIndex] * 100)}%`;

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
    // A stacked shell on a phone; two columns on a desktop, where the settings
    // sheet becomes the left sidebar. Grid rather than flex-row so the header
    // can span the whole width on a phone but sit above only the preview here,
    // and so source order does not matter. Every in-flow child must therefore
    // declare its own desktop:col-start-*/desktop:row-start-*, or grid
    // auto-flow will place it somewhere of its own choosing.
    <main className="flex h-dvh flex-col overflow-hidden bg-zinc-100 desktop:grid desktop:grid-cols-[18rem_1fr] desktop:grid-rows-[auto_1fr] lg:desktop:grid-cols-[20rem_1fr] xl:desktop:grid-cols-[22rem_1fr] dark:bg-zinc-950">
      <header className="z-20 flex shrink-0 items-center gap-3 border-b border-zinc-200 bg-white px-3 py-2 desktop:col-start-2 desktop:row-start-1 desktop:gap-4 desktop:px-4 dark:border-zinc-800 dark:bg-zinc-900">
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

        {/* One button cycling three steps is right for a thumb, wrong for a mouse. */}
        <button
          type="button"
          onClick={() => setMobileZoomIndex((i) => (i + 1) % MOBILE_ZOOM_STEPS.length)}
          aria-label="Change preview zoom"
          className="h-10 rounded-lg border border-zinc-300 px-3 text-sm font-medium tabular-nums desktop:hidden dark:border-zinc-600"
        >
          {MOBILE_ZOOM_STEPS[mobileZoomIndex]}×
        </button>

        <div
          role="group"
          aria-label="Preview zoom"
          className="hidden h-10 items-center rounded-lg border border-zinc-300 desktop:flex mouse:h-9 dark:border-zinc-600"
        >
          <button
            type="button"
            onClick={() => setDesktopZoomIndex((i) => Math.max(0, i - 1))}
            disabled={desktopZoomIndex === 0}
            aria-label="Zoom out"
            className="h-full w-9 rounded-l-lg text-lg leading-none text-zinc-600 disabled:opacity-40 desktop:cursor-pointer desktop:hover:bg-zinc-100 desktop:disabled:hover:bg-transparent dark:text-zinc-300 dark:desktop:hover:bg-zinc-800"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setDesktopZoomIndex(DESKTOP_DEFAULT_ZOOM)}
            aria-label={`Preview zoom ${zoomPercent}. Reset to 100%`}
            title="Reset to 100%"
            className="h-full w-16 border-x border-zinc-300 text-sm font-medium tabular-nums text-zinc-700 desktop:cursor-pointer desktop:hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-200 dark:desktop:hover:bg-zinc-800"
          >
            {zoomPercent}
          </button>
          <button
            type="button"
            onClick={() =>
              setDesktopZoomIndex((i) => Math.min(DESKTOP_ZOOM_STEPS.length - 1, i + 1))
            }
            disabled={desktopZoomIndex === DESKTOP_ZOOM_STEPS.length - 1}
            aria-label="Zoom in"
            className="h-full w-9 rounded-r-lg text-lg leading-none text-zinc-600 disabled:opacity-40 desktop:cursor-pointer desktop:hover:bg-zinc-100 desktop:disabled:hover:bg-transparent dark:text-zinc-300 dark:desktop:hover:bg-zinc-800"
          >
            +
          </button>
          {/* Focus stays on the button, whose label does not change, so the new
              zoom has to be announced separately. */}
          <span aria-live="polite" className="sr-only">
            {zoomPercent}
          </span>
        </div>

        <button
          type="button"
          onClick={download}
          disabled={!preview || stale}
          className="h-10 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white disabled:opacity-50 active:bg-sky-700 mouse:h-9 desktop:cursor-pointer desktop:hover:bg-sky-700 desktop:disabled:hover:bg-sky-600"
        >
          Download
        </button>
      </header>

      {/*
        The sheet's height arrives as a custom property rather than a plain
        inline `padding-bottom`, so that desktop:pb-0 can override it through
        ordinary cascade order. An inline value would beat any class.

        scrollbar-gutter keeps a classic scrollbar from starting a reflow loop:
        it would narrow the pane, drop a page from each row, lengthen the grid
        and so confirm its own existence.
      */}
      <div
        className="min-h-0 flex-1 overflow-auto pb-[var(--sheet-h)] desktop:col-start-2 desktop:row-start-2 desktop:pb-0 desktop:[scrollbar-gutter:stable]"
        style={{ "--sheet-h": `${sheetHeight}px` } as CSSProperties}
      >
        <PreviewPane
          bytes={preview?.bytes ?? null}
          aspect={aspect}
          zoom={zoom}
          stale={stale}
          layout={desktop ? "desktop" : "mobile"}
        />
      </div>

      {/*
        Both insets stay set and a max-width is added, so margin-left:auto
        resolves the over-constrained box flush right on a desktop, clear of the
        sidebar. Setting `right` instead would mix a physical property with the
        logical `inset-inline` of inset-x-3 and depend on their emitted order.
      */}
      {error && (
        <button
          type="button"
          onClick={() => setError(null)}
          className="fixed inset-x-3 top-16 z-40 rounded-lg bg-red-600 p-3 text-left text-sm text-white shadow-lg desktop:ml-auto desktop:max-w-sm desktop:cursor-pointer desktop:hover:bg-red-700"
        >
          {error}
          <span className="mt-1 block text-xs opacity-70">
            <span className="desktop:hidden">Tap to dismiss</span>
            <span className="hidden desktop:inline">Click to dismiss</span>
          </span>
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
