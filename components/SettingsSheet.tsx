"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { FILE_INPUT_ID, MADE_BY } from "./Dropzone";
import { RunList } from "./RunList";
import { CheckboxRow } from "./controls/CheckboxRow";
import { Segmented } from "./controls/Segmented";
import { Slider } from "./controls/Slider";
import {
  COLUMNS_MAX,
  COLUMNS_MIN,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  FONT_SIZE_STEP,
  fontSizeLabel,
  type LoadedPaper,
  type PaperFilter,
  type Settings,
} from "../lib/settings";
import type { RunMode } from "../lib/types";

const COLUMN_TICKS = Array.from({ length: COLUMNS_MAX - COLUMNS_MIN + 1 }, (_, i) =>
  String(COLUMNS_MIN + i),
);

export type Detent = "peek" | "half" | "full";

interface SettingsSheetProps {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  papers: LoadedPaper[];
  onFilterChange: (paperId: string, patch: Partial<PaperFilter>) => void;
  onRunChange: (paperId: string, index: number, mode: RunMode) => void;
  onAutofit: () => void;
  autofitNote: string | null;
  detent: Detent;
  onDetentChange: (detent: Detent) => void;
  onHeightChange: (height: number) => void;
  onReset: () => void;
}

/**
 * Peek height is sized so the two controls the user reaches for most - columns
 * and font size - are both fully usable without covering the preview.
 */
const PEEK_HEIGHT = 268;

export function SettingsSheet(props: SettingsSheetProps) {
  const { settings, onChange, detent, onDetentChange, onHeightChange } = props;

  const [viewportHeight, setViewportHeight] = useState(800);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);

  useEffect(() => {
    const measure = () => setViewportHeight(window.innerHeight);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const heightFor = (d: Detent) =>
    d === "peek" ? PEEK_HEIGHT : d === "half" ? viewportHeight * 0.55 : viewportHeight * 0.9;

  const height = dragHeight ?? heightFor(detent);
  const hasTiles = props.papers.some((paper) => paper.runs.some((run) => run.mode === "tile"));

  useEffect(() => {
    onHeightChange(Math.min(height, PEEK_HEIGHT));
  }, [height, onHeightChange]);

  // Dragging the handle resizes the sheet live, then snaps to the nearest
  // detent. Sliders sit inside the peek height so the preview stays visible
  // while they are being dragged.
  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startHeight: height };
    setDragHeight(height);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const next = drag.startHeight - (e.clientY - drag.startY);
    setDragHeight(Math.max(96, Math.min(viewportHeight * 0.92, next)));
  };

  const onPointerUp = () => {
    if (!dragRef.current) return;
    const current = dragHeight ?? height;
    const detents: Detent[] = ["peek", "half", "full"];
    const nearest = detents.reduce((best, d) =>
      Math.abs(heightFor(d) - current) < Math.abs(heightFor(best) - current) ? d : best,
    );
    dragRef.current = null;
    setDragHeight(null);
    onDetentChange(nearest);
  };

  return (
    // On a desktop this is the left column of the shell's grid rather than a
    // sheet. The dragged height goes out as a custom property so desktop:h-auto
    // can override it in the cascade; an inline `height` would beat any class.
    // min-h-0 and overflow-hidden stop a grid item's `min-height: auto` from
    // blowing the column open, leaving the body below as the only scroller.
    <section
      style={{ "--sheet-h": `${height}px` } as CSSProperties}
      className="fixed inset-x-0 bottom-0 z-30 flex h-[var(--sheet-h)] flex-col rounded-t-2xl border-t border-zinc-200 bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.12)] desktop:static desktop:col-start-1 desktop:row-start-1 desktop:row-end-3 desktop:h-auto desktop:min-h-0 desktop:overflow-hidden desktop:rounded-none desktop:border-t-0 desktop:border-r desktop:shadow-none dark:border-zinc-700 dark:bg-zinc-900"
    >
      {/* The sidebar's own heading, standing in for the drag handle. */}
      <div className="hidden shrink-0 items-baseline gap-2 border-b border-zinc-200 px-4 py-3 desktop:flex dark:border-zinc-700">
        <h1 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-white">
          Question Formatter
        </h1>
        <span className="text-[11px] text-zinc-400">Settings</span>
      </div>

      {/*
        desktop:hidden belongs on this wrapper, not on the spans inside it:
        display:none takes it out of hit-testing, so the drag handlers and the
        detent-cycling click cannot fire on a desktop at all.
      */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={() => onDetentChange(detent === "full" ? "peek" : detent === "half" ? "full" : "half")}
        className="flex shrink-0 cursor-grab touch-none flex-col items-center py-2 active:cursor-grabbing desktop:hidden"
      >
        <span className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-600" />
        <span className="mt-1 text-[11px] font-medium text-zinc-400">
          {detent === "peek" ? "Settings — drag up for more" : "Settings"}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 desktop:pb-8">
        <div className="space-y-5 desktop:space-y-4">
          <Slider
            label="Columns"
            value={String(settings.columns)}
            min={COLUMNS_MIN}
            max={COLUMNS_MAX}
            step={1}
            current={settings.columns}
            onChange={(columns) => onChange({ columns })}
            ticks={COLUMN_TICKS}
          />

          <Slider
            label="Font size"
            value={`${settings.fontSize}pt · ${fontSizeLabel(settings.fontSize)}`}
            min={FONT_SIZE_MIN}
            max={FONT_SIZE_MAX}
            step={FONT_SIZE_STEP}
            current={settings.fontSize}
            onChange={(fontSize) => onChange({ fontSize })}
            ticks={["Tiny", "Small", "Compact", "Medium"]}
          />

          <Segmented
            label="Options layout"
            value={settings.optionLayout}
            onChange={(optionLayout) => onChange({ optionLayout })}
            options={[
              { value: "lines", label: "One per line" },
              { value: "runon", label: "Run-on" },
            ]}
          />

          <Group title="Fit to a page budget">
            <div className="flex items-end gap-2">
              <label className="flex-1">
                <span className="block text-xs text-zinc-500 dark:text-zinc-400">Target pages</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={settings.targetPages}
                  onChange={(e) => onChange({ targetPages: Math.max(1, Number(e.target.value) || 1) })}
                  className="mt-1 h-11 w-full rounded-lg border border-zinc-300 bg-transparent px-3 text-base mouse:h-9 mouse:px-2.5 mouse:text-sm desktop:hover:border-zinc-400 dark:border-zinc-600 dark:desktop:hover:border-zinc-500"
                />
              </label>
              <button
                type="button"
                onClick={props.onAutofit}
                className="h-11 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white active:bg-sky-700 mouse:h-9 mouse:px-3 desktop:cursor-pointer desktop:hover:bg-sky-700"
              >
                Auto-fit
              </button>
            </div>
            {props.autofitNote && (
              <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{props.autofitNote}</p>
            )}
          </Group>

          <Group title="Spacing and rules">
            <Slider
              label="Line spacing"
              value={settings.lineSpacing.toFixed(2)}
              min={1}
              max={1.6}
              step={0.05}
              current={settings.lineSpacing}
              onChange={(lineSpacing) => onChange({ lineSpacing })}
            />
            <CheckboxRow
              label="Line between questions"
              checked={settings.dividers}
              onChange={(dividers) => onChange({ dividers })}
            />
            <CheckboxRow
              label="Keep each question in one column"
              detail="Turned off automatically for questions taller than a column"
              checked={settings.keepTogether}
              onChange={(keepTogether) => onChange({ keepTogether })}
            />
          </Group>

          <Group title="Page">
            <Segmented
              label="Paper size"
              value={settings.paper}
              onChange={(paper) => onChange({ paper })}
              options={[
                { value: "a4", label: "A4" },
                { value: "letter", label: "Letter" },
              ]}
            />
            <Segmented
              label="Margins"
              value={settings.margin}
              onChange={(margin) => onChange({ margin })}
              options={[
                { value: "narrow", label: "Narrow" },
                { value: "normal", label: "Normal" },
                { value: "wide", label: "Wide" },
              ]}
            />
            <Segmented
              label="Typeface"
              value={settings.fontFamily}
              onChange={(fontFamily) => onChange({ fontFamily })}
              options={[
                { value: "helvetica", label: "Helvetica" },
                { value: "times", label: "Times" },
              ]}
            />
          </Group>

          <Group title="Heading">
            <label className="block">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400">Your own title</span>
              <input
                type="text"
                value={settings.customTitle}
                placeholder="e.g. Head & Neck 4"
                onChange={(e) => onChange({ customTitle: e.target.value })}
                className="mt-1 h-11 w-full rounded-lg border border-zinc-300 bg-transparent px-3 text-base mouse:h-9 mouse:px-2.5 mouse:text-sm desktop:hover:border-zinc-400 dark:border-zinc-600 dark:desktop:hover:border-zinc-500"
              />
            </label>
            <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
              Or reprint parts of the original heading:
            </p>
            <HeaderToggles {...props} />
          </Group>

          <Group title="Pages and how to treat them">
            <p className="-mt-1 mb-1 text-xs text-zinc-500 dark:text-zinc-400">
              Detected automatically. Change any range if the guess is wrong.
            </p>
            {props.papers.map((paper) => (
              <RunList
                key={paper.id}
                paper={paper}
                showName={props.papers.length > 1}
                onRunChange={props.onRunChange}
              />
            ))}
          </Group>

          {hasTiles && (
            <Group title="Tiled pages">
              <Slider
                label="Original pages per sheet"
                value={String(settings.nUp)}
                min={1}
                max={9}
                step={1}
                current={settings.nUp}
                onChange={(nUp) => onChange({ nUp })}
                ticks={["1", "2", "3", "4", "5", "6", "7", "8", "9"]}
              />
              <CheckboxRow
                label="Outline each tile"
                detail="Helps tell pages apart at 6-up and beyond"
                checked={settings.tileBorder}
                onChange={(tileBorder) => onChange({ tileBorder })}
              />
              <p className="text-xs text-zinc-400 dark:text-zinc-500">
                Tiled pages keep their original look, including diagrams and photos. Their text is
                not re-flowed and scanned text is not recognised.
              </p>
            </Group>
          )}

          <Group title="Questions to include">
            {props.papers
              .filter((paper) => paper.questions.length > 0)
              .map((paper) => (
                <PaperFilters
                  key={paper.id}
                  paper={paper}
                  showName={props.papers.length > 1}
                  onFilterChange={props.onFilterChange}
                />
              ))}
            {props.papers.every((paper) => paper.questions.length === 0) && (
              <p className="text-xs text-zinc-400 dark:text-zinc-500">
                No numbered questions were found, so there is nothing to filter here.
              </p>
            )}
            {props.papers.length > 1 && (
              <div className="mt-3 space-y-1 border-t border-zinc-200 pt-3 dark:border-zinc-700">
                <CheckboxRow
                  label="Continue each paper where the last one ended"
                  detail="Otherwise each paper starts on a new page"
                  checked={settings.continuousFlow}
                  onChange={(continuousFlow) => onChange({ continuousFlow })}
                />
                <CheckboxRow
                  label="Show a heading for each paper"
                  detail="Its exam title, or the file name when it has none"
                  checked={settings.showPaperHeadings}
                  onChange={(showPaperHeadings) => onChange({ showPaperHeadings })}
                />
                <CheckboxRow
                  label="Renumber questions continuously"
                  detail="Otherwise each paper keeps its own numbering"
                  checked={settings.continuousNumbering}
                  onChange={(continuousNumbering) => onChange({ continuousNumbering })}
                />
              </div>
            )}
          </Group>

          <div className="flex gap-2 pt-2">
            {/*
              A label rather than a button: it activates the file input natively,
              which is the only reliable way to open the picker on mobile.
            */}
            <label
              htmlFor={FILE_INPUT_ID}
              className="flex h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border border-zinc-300 text-sm font-medium mouse:h-9 desktop:hover:bg-zinc-50 dark:border-zinc-600 dark:desktop:hover:bg-zinc-800"
            >
              Add another PDF
            </label>
            <button
              type="button"
              onClick={props.onReset}
              className="h-11 rounded-lg border border-zinc-300 px-4 text-sm font-medium text-zinc-500 mouse:h-9 mouse:px-3 desktop:cursor-pointer desktop:hover:bg-zinc-50 desktop:hover:text-zinc-700 dark:border-zinc-600 dark:desktop:hover:bg-zinc-800 dark:desktop:hover:text-zinc-300"
            >
              Reset
            </button>
          </div>

          <p className="pt-1 text-center text-[11px] text-zinc-400 dark:text-zinc-500">{MADE_BY}</p>
        </div>
      </div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-zinc-200 pt-4 desktop:pt-3.5 dark:border-zinc-700">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-zinc-400 desktop:mb-2">
        {title}
      </h2>
      <div className="space-y-3 desktop:space-y-2.5">{children}</div>
    </div>
  );
}

function HeaderToggles({ settings, onChange, papers }: SettingsSheetProps) {
  const header = papers[0]?.header;
  const centre = header?.centre.join(" — ");

  return (
    <div className="mt-1">
      <CheckboxRow
        label="Centre name"
        detail={centre}
        disabled={!centre}
        checked={settings.showCentre}
        onChange={(showCentre) => onChange({ showCentre })}
      />
      <CheckboxRow
        label="Exam"
        detail={header?.exam}
        disabled={!header?.exam}
        checked={settings.showExam}
        onChange={(showExam) => onChange({ showExam })}
      />
      <CheckboxRow
        label="Course"
        detail={header?.course}
        disabled={!header?.course}
        checked={settings.showCourse}
        onChange={(showCourse) => onChange({ showCourse })}
      />
      <CheckboxRow
        label="Batch"
        detail={header?.batch}
        disabled={!header?.batch}
        checked={settings.showBatch}
        onChange={(showBatch) => onChange({ showBatch })}
      />
      <CheckboxRow
        label="Year"
        detail={header?.year}
        disabled={!header?.year}
        checked={settings.showYear}
        onChange={(showYear) => onChange({ showYear })}
      />
    </div>
  );
}

function PaperFilters({
  paper,
  showName,
  onFilterChange,
}: {
  paper: LoadedPaper;
  showName: boolean;
  onFilterChange: (paperId: string, patch: Partial<PaperFilter>) => void;
}) {
  const numbers = paper.questions.map((q) => q.number);
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const tfCount = paper.questions.filter((q) => q.kind === "tf").length;
  const mcqCount = paper.questions.filter((q) => q.kind === "mcq").length;
  const openCount = paper.questions.filter((q) => q.kind === "open").length;

  return (
    <div className={showName ? "border-b border-zinc-100 pb-3 last:border-0 dark:border-zinc-800" : ""}>
      {showName && (
        <div className="mb-1 truncate text-sm font-medium text-zinc-700 dark:text-zinc-200">
          {paper.name}
        </div>
      )}
      {tfCount > 0 && (
        <CheckboxRow
          label={`True / false questions (${tfCount})`}
          checked={paper.filter.includeTf}
          onChange={(includeTf) => onFilterChange(paper.id, { includeTf })}
        />
      )}
      {mcqCount > 0 && (
        <CheckboxRow
          label={`Single best answer (${mcqCount})`}
          checked={paper.filter.includeMcq}
          onChange={(includeMcq) => onFilterChange(paper.id, { includeMcq })}
        />
      )}
      {openCount > 0 && (
        <CheckboxRow
          label={`Written answer, no options (${openCount})`}
          checked={paper.filter.includeOpen}
          onChange={(includeOpen) => onFilterChange(paper.id, { includeOpen })}
        />
      )}
      <div className="mt-2 flex items-center gap-2">
        <span className="text-xs text-zinc-500 dark:text-zinc-400">Numbers</span>
        <input
          type="number"
          min={min}
          max={max}
          value={paper.filter.from}
          onChange={(e) => onFilterChange(paper.id, { from: Number(e.target.value) })}
          className="h-11 w-20 rounded-lg border border-zinc-300 bg-transparent px-2 text-base mouse:h-9 mouse:w-16 mouse:text-sm dark:border-zinc-600"
        />
        <span className="text-xs text-zinc-400">to</span>
        <input
          type="number"
          min={min}
          max={max}
          value={paper.filter.to}
          onChange={(e) => onFilterChange(paper.id, { to: Number(e.target.value) })}
          className="h-11 w-20 rounded-lg border border-zinc-300 bg-transparent px-2 text-base mouse:h-9 mouse:w-16 mouse:text-sm dark:border-zinc-600"
        />
        <span className="text-xs text-zinc-400">of {min}–{max}</span>
      </div>
    </div>
  );
}
