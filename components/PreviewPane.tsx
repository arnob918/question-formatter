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
  /** Display width multiplier for zooming. */
  zoom: number;
  stale: boolean;
}

/** Horizontal padding around the page stack, in px. */
const GUTTER = 12;

export function PreviewPane({ bytes, aspect, zoom, stale }: PreviewPaneProps) {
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

  const pageWidth = Math.max(120, Math.round(available * zoom) - GUTTER * 2);

  return (
    <div ref={rootRef} className="w-full">
      {doc === null ? (
        <div className="p-10 text-center text-sm text-zinc-400">Preparing preview…</div>
      ) : (
        <div
          style={{ padding: GUTTER }}
          className={`flex w-fit min-w-full flex-col items-center gap-4 transition-opacity ${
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
              eager={i < 2}
            />
          ))}
          <div className="pb-2 text-xs text-zinc-400">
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

  return (
    <div
      ref={holderRef}
      style={{ width, aspectRatio: visible ? undefined : aspect }}
      className="shrink-0 overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-black/10"
    >
      <canvas ref={canvasRef} className="block h-auto w-full" />
    </div>
  );
}
