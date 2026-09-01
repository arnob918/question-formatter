import { PDFDocument, grayscale } from "pdf-lib";
import { MARGINS, PAGE_SIZES, type Settings } from "../settings";

export interface TileRequest {
  /** Original file bytes. */
  source: Uint8Array;
  /** 1-based inclusive page range to tile. */
  from: number;
  to: number;
}

/**
 * Shrink original pages and lay them out N-up on the target sheet.
 *
 * This is the mode that works on any PDF at all, because it never parses
 * anything: pages are embedded as-is, so slides, photographs and scans keep
 * their figures exactly, and text stays vector rather than being rasterised.
 */
export async function tile(requests: TileRequest[], settings: Settings): Promise<Uint8Array> {
  const sheet = PAGE_SIZES[settings.paper];
  const margin = MARGINS[settings.margin];
  const out = await PDFDocument.create();

  const perSheet = Math.max(1, Math.min(16, Math.round(settings.nUp)));
  const { columns, rows } = gridFor(perSheet, sheet.width, sheet.height);
  const gutter = settings.tileBorder ? 8 : 4;

  const cellWidth = (sheet.width - 2 * margin - (columns - 1) * gutter) / columns;
  const cellHeight = (sheet.height - 2 * margin - (rows - 1) * gutter) / rows;

  for (const request of requests) {
    const src = await PDFDocument.load(request.source, { ignoreEncryption: true });
    const total = src.getPageCount();
    const from = Math.max(1, request.from);
    const to = Math.min(total, request.to);
    if (to < from) continue;

    const indices = [];
    for (let p = from; p <= to; p++) indices.push(p - 1);

    // embedPages keeps each source page as a reusable XObject.
    const embedded = await out.embedPdf(src, indices);

    for (let i = 0; i < embedded.length; i++) {
      const slot = i % perSheet;
      const page = slot === 0 ? out.addPage([sheet.width, sheet.height]) : out.getPage(out.getPageCount() - 1);

      const column = slot % columns;
      const row = Math.floor(slot / columns);
      const cellX = margin + column * (cellWidth + gutter);
      // pdf-lib's origin is bottom-left, so the first row is the top one.
      const cellY = sheet.height - margin - (row + 1) * cellHeight - row * gutter;

      const source = embedded[i];
      const inset = settings.tileBorder ? 3 : 0;
      const boxWidth = cellWidth - inset * 2;
      const boxHeight = cellHeight - inset * 2;
      const scale = Math.min(boxWidth / source.width, boxHeight / source.height);
      const drawWidth = source.width * scale;
      const drawHeight = source.height * scale;

      page.drawPage(source, {
        x: cellX + inset + (boxWidth - drawWidth) / 2,
        y: cellY + inset + (boxHeight - drawHeight) / 2,
        width: drawWidth,
        height: drawHeight,
      });

      if (settings.tileBorder) {
        // borderColor must be given explicitly: pdf-lib fills a rectangle with
        // solid black when neither `color` nor `borderColor` is set, which would
        // paint over the tile that was just drawn.
        page.drawRectangle({
          x: cellX,
          y: cellY,
          width: cellWidth,
          height: cellHeight,
          borderWidth: 0.4,
          borderColor: grayscale(0.75),
        });
      }
    }
  }

  if (out.getPageCount() === 0) out.addPage([sheet.width, sheet.height]);
  return out.save();
}

/**
 * Choose a grid for N pages per sheet.
 *
 * Both source pages and the target sheet are usually portrait, so putting two
 * of them side by side wastes less than stacking them; beyond that the grid
 * stays as square as the count allows.
 */
export function gridFor(perSheet: number, sheetWidth: number, sheetHeight: number) {
  const table: Record<number, { columns: number; rows: number }> = {
    1: { columns: 1, rows: 1 },
    2: { columns: 2, rows: 1 },
    3: { columns: 3, rows: 1 },
    4: { columns: 2, rows: 2 },
    5: { columns: 3, rows: 2 },
    6: { columns: 3, rows: 2 },
    7: { columns: 4, rows: 2 },
    8: { columns: 4, rows: 2 },
    9: { columns: 3, rows: 3 },
    12: { columns: 4, rows: 3 },
    16: { columns: 4, rows: 4 },
  };
  const chosen = table[perSheet];
  if (chosen) return chosen;

  const columns = Math.ceil(Math.sqrt(perSheet));
  void sheetWidth;
  void sheetHeight;
  return { columns, rows: Math.ceil(perSheet / columns) };
}
