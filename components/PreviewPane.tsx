"use client";

import { useEffect, useRef, useState } from "react";
import { loadPdfjs } from "../lib/pdf/parse";

type PdfjsModule = Awaited<ReturnType<typeof loadPdfjs>>;
type PdfDocument = Awaited<ReturnType<PdfjsModule["getDocument"]>["promise"]>;

interface PreviewPaneProps {
  /** Bytes of the generated PDF. A new array means a new render. */
  bytes: Uint8Array | null;
  /** Page aspect ratio (width / height), used to size placeholders. */
  aspect: number;
  /**
   * Zoom multiplier. What it multiplies depends on the layout: the viewport
   * width on a phone, a fixed readable page width on a desktop. The two
   * ladders are not interchangeable, which is why they are separate in Page.
   */
  zoom: number;
  stale: boolean;
  /**
   * Kept in step with the `desktop` CSS variant. Only the arithmetic below
   * needs it - a canvas backing store is a number, not a class.
   */
  layout: "mobile" | "desktop";
}

/** Horizontal padding around the page stack, in px. */
const GUTTER = 12;
/** A desktop pane can afford more air around the grid. */
const DESKTOP_GUTTER = 24;
/** Must match `gap-4` on the stack. Only feeds the eager-page count. */
const GAP = 16;

/**
 * Desktop 100%: an A4 page 440px wide is 622px tall, so a whole page and its
 * number fit the preview of a 1440x900 laptop, and two sit side by side on
 * anything 1280 or wider.
 *
 * Making this an absolute size rather than a fraction of the pane is also what
 * keeps the canvases still: at any normal desktop width the clamp below does
 * not bind, so `pageWidth` does not depend on `available` and neither the
 * sidebar appearing nor a window drag re-rasterises anything.
 */
const BASE_PAGE_WIDTH = 440;

export function PreviewPane({ bytes, aspect, zoom, stale, layout }: PreviewPaneProps) {
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);

  // Measured on a full-width element so the reading is the width of the
  // scroll viewport, not of the (possibly zoomed, wider) page stack inside it.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(root);
    setAvailable(root.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!bytes) {
      setDoc(null);
      return;
    }

    let cancelled = false;
    let task: { promise: Promise<PdfDocument>; destroy: () => Promise<void> } | null = null;

    void (async () => {
      const pdfjs = await loadPdfjs();
      if (cancelled) return;
      // pdf.js takes ownership of the buffer it is given, so hand it a copy and
      // keep the original for the download button.
      task = pdfjs.getDocument({ data: bytes.slice() });
      try {
        const loaded = await task.promise;
        if (cancelled) return;
        setDoc(loaded);
      } catch {
        if (!cancelled) setDoc(null);
      }
    })();

    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [bytes]);

  const desktop = layout === "desktop";
  const gutter = desktop ? DESKTOP_GUTTER : GUTTER;

  // The clamp uses a floored width so a fractional measurement cannot shave a
  // page off a row and leave it stranded on its own line.
  const pageWidth = desktop
    ? Math.max(
        120,
        Math.min(Math.round(BASE_PAGE_WIDTH * zoom), Math.floor(available) - gutter * 2),
      )
    : Math.max(120, Math.round(available * zoom) - GUTTER * 2);

  // Render the first two rows up front. On a phone this is exactly the first
  // two pages at every zoom, as it was: at 1x the ratio cannot exceed 1 because
  // `round` is never below `floor`, and beyond 1x a page is wider than the pane.
  const content = Math.max(0, Math.floor(available) - gutter * 2);
  const perRow = Math.max(1, Math.floor((content + GAP) / (pageWidth + GAP)));
  const eagerCount = perRow * 2;

  return (
    <div ref={rootRef} className="w-full">
      {doc === null ? (
        <div className="p-10 text-center text-sm text-zinc-400">Preparing preview…</div>
      ) : (
        // flex-wrap has to stay behind the variant: on a column container it
        // wraps into further columns, which on a phone above 1x would put a
        // second column of pages off to the right.
        <div
          style={{ padding: gutter }}
          className={`flex w-fit min-w-full flex-col items-center gap-4 transition-opacity desktop:flex-row desktop:flex-wrap desktop:justify-center ${
            stale ? "opacity-50" : "opacity-100"
          }`}
        >
          {Array.from({ length: doc.numPages }, (_, i) => (
            <PdfPage
              key={i}
              doc={doc}
              pageNumber={i + 1}
              aspect={aspect}
              width={pageWidth}
              eager={i < eagerCount}
            />
          ))}
          {/* basis-full gives the caption its own line once pages wrap. */}
          <div className="pb-2 text-xs text-zinc-400 desktop:basis-full desktop:pt-2 desktop:text-center">
            {doc.numPages} page{doc.numPages === 1 ? "" : "s"}
          </div>
        </div>
      )}
    </div>
  );
}

/** Maximum backing-store scale; beyond this the memory cost outweighs sharpness. */
const MAX_PIXEL_RATIO = 2;

interface PdfPageProps {
  doc: PdfDocument;
  pageNumber: number;
  aspect: number;
  /** Rendered CSS width in px. */
  width: number;
  /** Render immediately instead of waiting to scroll into view. */
  eager: boolean;
}

function PdfPage({ doc, pageNumber, aspect, width, eager }: PdfPageProps) {
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(eager);

  // Only pages the user can actually reach are rasterised: a long document at
  // high zoom would otherwise stall a phone on pages nobody has scrolled to.
  useEffect(() => {
    if (visible) return;
    const holder = holderRef.current;
    if (!holder) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true);
      },
      { rootMargin: "400px" },
    );
    observer.observe(holder);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || width <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let task: { promise: Promise<void>; cancel: () => void } | null = null;

    void (async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;

      const base = page.getViewport({ scale: 1 });
      const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      const viewport = page.getViewport({ scale: (width * ratio) / base.width });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      const context = canvas.getContext("2d");
      if (!context) return;

      task = page.render({ canvas, canvasContext: context, viewport });
      try {
        await task.promise;
      } catch {
        // A cancelled render is expected whenever settings change mid-flight.
      }
    })();

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, visible, width]);

  // The number goes outside the sheet, which clips its own overflow. Wrapping
  // pages lose the reading order a single column gave for free; a phone still
  // has that column, so the label is not rendered there.
  return (
    <div style={{ width }} className="shrink-0">
      <div
        ref={holderRef}
        style={{ aspectRatio: visible ? undefined : aspect }}
        className="overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-black/10"
      >
        <canvas ref={canvasRef} className="block h-auto w-full" />
      </div>
      <div className="mt-1 hidden text-center text-[11px] tabular-nums text-zinc-400 desktop:block">
        {pageNumber}
      </div>
    </div>
  );
}
