# Question Formatter






Re-flows PDFs into far fewer pages so they are cheap to print, without losing content. Everything
runs in the browser — no upload leaves the device.

| Source | Result |
|---|---|
| 50-question paper, 10 pages | **3 pages** in two columns, **2** in three columns with run-on options |
| Open-ended paper whose content is diagrams, 5 pages | **2 pages**, figures carried through |
| Merged study pack: questions + slides + photos, 388 pages | **97 pages** |

It handles three shapes of document, choosing per range of pages:

- **Questions** — numbered questions are re-flowed into narrow columns. Conventions are detected,
  not assumed: `(1 of 50 )`, `Q 1:`, `1.`, `Question 1`; options `a)`, `(a)`, `A.`, roman; answers
  `Correct Ans : X`, `Ans: X`, `Key: X`; a right-hand true/false column; or no options at all.
- **Notes and prose** — paragraphs and headings re-flowed into columns.
- **Tiled pages** — slides, scans and photographs, where there is no useful text to re-flow, are
  shrunk and laid out N-up on each sheet. This works on any PDF because it never parses anything,
  and it keeps figures exactly. Scanned text is *not* recognised, so it stays unsearchable.

Detection is a proposal, not a verdict: every page range shows the mode it picked and can be
changed to any of the four (including leaving it out).

## Why a question paper is so long to begin with

Measured from a real source paper:

- Body text stops around x=450 on a 612pt-wide page. Over a quarter of every page is empty margin,
  used only to park a single `T`/`F` glyph out at x=529.
- The line pitch is 19.5pt for ~10pt text, close to double-spaced.
- Every option gets a full-width line no matter how short, so `d) X` and `e) II` each burn one.
- A ~140pt masthead sits on page 1.

The app rebuilds the page from the parsed content instead of scaling the original down, so the text
stays sharp vector type at whatever size you choose.

## Using it

1. Upload one or more PDFs.
2. Drag **Columns** and **Font size**. The preview is the actual output PDF, re-rendered live.
3. **Download**.

The settings sheet has three heights — drag the handle. At its resting height the two main sliders
stay usable with the preview still visible.

### What you can change

| | |
|---|---|
| **Columns** | 1–5 |
| **Font size** | 5–11pt |
| **Options layout** | one per line, or run-on (all five flowing as one paragraph) |
| **Fit to a page budget** | give a target page count; finds the largest font that still fits |
| **Spacing** | line spacing, rules between questions, keep-question-in-one-column |
| **Page** | A4 / Letter, margins, Helvetica / Times |
| **Heading** | your own title, or reprint any part of the original masthead |
| **Questions** | filter by number range and by type (true/false vs single-best-answer) |
| **Several papers** | merge into one booklet: run each paper on from the last or start it on a fresh page, per-paper headings, optional renumbering |
| **Page ranges** | a mode per detected range: questions, prose, tiled, or left out |
| **Tiled pages** | 1–9 original pages per sheet, with optional outlines |

Appearance settings persist in the browser; the per-file question filters belong to the upload.

## Limits

English text. No OCR — a scanned page is tiled as an image, so its text is neither re-flowed nor
searchable. There is no per-question editor, so when a document is read wrongly the recourse is the
mode control on its page range.

`pnpm verify:parse` guards the original paper format against regressions and `pnpm verify:generic`
covers convention detection; run either against a new paper you are unsure of.

## Development

This project uses **pnpm**.

```bash
pnpm install         # also copies the pdf.js worker into public/
pnpm dev
pnpm build
```

To test on a phone, run `pnpm dev` and open the printed Network URL on a device on the same Wi-Fi.

`pnpm-workspace.yaml` denies `core-js`'s postinstall script. That script only prints a funding
banner and compiles nothing, so denying it is both safe and what keeps a clean install from
stopping to ask.

### Verification

```bash
pnpm verify                          # typecheck + all three suites
pnpm verify:parse   "paper.pdf"
pnpm verify:layout  "paper.pdf" --write ./out
pnpm verify:generic                  # synthetic only
pnpm verify:generic a.pdf b.pdf      # plus real documents
```

The scripts import the app's own TypeScript modules directly (via Node's type stripping and a small
resolve hook in `scripts/`), so they exercise exactly the code that ships rather than a copy.

- **`verify:parse`** asserts the parse of a real paper: question count and numbering, five options
  each, every true/false marker present, answers on every MCQ, header fields, and the specific
  places where naive text extraction goes wrong — a marker welded onto the option text, markers
  desynced from their options, a wrapped option whose marker is centred between its two lines, and
  options written `d)Foo` or ` a) Foo`.
- **`verify:layout`** runs the real layout engine: a page-count grid over every column/layout
  combination, monotonicity of page count against font size (which is what makes autofit's binary
  search valid), autofit maximality, filters, merging, extreme configurations, timing budgets, and
  a **content-preservation round trip** — it re-extracts the generated PDF and checks that every
  stem, every option, every answer and all 125 T/F markers survived.

- **`verify:generic`** covers the generic path with synthetic inputs that need no files: which
  convention wins on each style of paper, that a numbered list or a table of contents is **not**
  read as questions, that the true/false column is found by position on both Letter and A4 and survives
  both a right-aligned annotation and a right-aligned page footer, that a repeated footer is flagged
  as furniture and kept out of the questions while two pages are too few to call one, that a
  two-column source is split at its gutter rather than welded across it, how each kind of page
  is classified, and that a final page holding one spilled-over line joins the paper instead of
  being reprinted whole as a tile. Any PDFs passed as arguments are additionally reported on, so real papers can be
  checked without committing anything private.

`--write` also emits sample PDFs, including tiled ones, so you can look at them.

Figure extraction needs a canvas, so it is covered by a browser test rather than these scripts.

## How it works

```
lib/pdf/extract.ts    pdf.js text runs -> positioned items
lib/pdf/furniture.ts  repeated running headers and footers, found and held aside
lib/pdf/columns.ts    gutter detection, so a two-column source is not welded
lib/pdf/rows.ts       items -> visual lines, split into body text and T/F marker
lib/pdf/profiles.ts   which numbering/option/answer conventions this paper uses
lib/pdf/segment.ts    lines -> header fields + questions + prose
lib/pdf/classify.ts   per-page features -> a mode per range of pages
lib/pdf/images.ts     figures, by cropping the gaps between text (browser only)
lib/render/measure.ts size-independent text width cache + word wrap
lib/render/layout.ts  pure: (sections, settings) -> jsPDF document + page count
lib/render/tile.ts    original pages embedded N-up, via pdf-lib
lib/render/assemble.ts   text and tile chunks concatenated into one document
lib/render/autofit.ts    binary search over font size for a target page count
```

A few decisions carry most of the design:

**Parsing works from coordinates, not reconstructed lines.** Line-based extraction gets these
papers wrong in several places; coordinates do not. The true/false column finds itself — bare `T`/`F`
runs that cluster tightly, each standing alone at the right end of a line that carries text — rather
than sitting at a constant, which was silently Letter-only and would have put A4 body text past the
threshold. Asking about the line a marker actually sits on beats any measurement taken across the
whole document, which a single right-aligned element elsewhere can throw off. Markers attach to
whichever option is open in reading order rather than by matching y, because a wrapped option's
marker is centred between its two lines and matches neither.

**Print furniture is removed before anything is measured.** A paper printed from a browser
carries the source URL, a timestamp and a page number in its margins, all right-aligned. Left in,
they do more than add noise: they sit exactly where a true/false column sits, which both hides that
column from detection and pads the right of the page until the gutter finder calls that strip a
second column of text — on one real paper, a footer beginning at x=551 hid a marker column at x=557
across all ten pages, and every `T`/`F` ended up welded to the end of its option. A line is
furniture when it is at the edge of the page, stands clear of the body text, and recurs at the same
height on most pages with its digits masked, so `Page 1 of 10` matches `Page 2 of 10`. Those rows
stay in the stream, flagged: segmentation skips them, while figure extraction still needs them,
because it crops the gaps between text and a gap measured as if the page ended above its footer
would crop the footer back in as a picture of itself.

**Conventions are scored, not assumed.** A bare `1.` is both a question marker and an ordinary
numbered list, so a candidate pattern only wins if the numbers it captures actually run in sequence,
and a longer run is required when no option list corroborates them.

**Figures are cropped, not decoded.** Reading placements out of the operator list means tracking the
transform stack through soft masks, image masks and page rotation. Cropping the vertical gaps
between text on a rendered page needs none of that — whatever the source did to draw the figure, the
pixels are already right — and gaps that turn out to be blank are simply discarded. A figure is never
drawn larger than it was in the source, and never given more than part of a column.

**The layout engine is a pure function.** No DOM, no React. That is what makes autofit affordable —
it runs a full layout per probe — and it is what the verification scripts drive directly. Autofit
skips drawing entirely (`measureOnly`), since `doc.text` dominates a pass and only the page count is
needed.

**Tiling did not require rewriting the layout engine.** jsPDF cannot embed PDF pages, so tiles go
through pdf-lib; each range emits its own chunk and the chunks are concatenated in order. Autofit
budgets for tiled pages first, since no font size changes how many sheets embedded originals need.

Every chunk is a separate PDF, so a chunk boundary is always a page boundary — which is why
"run each paper on from the last" is a question about how much goes into one chunk rather than a
layout setting. Papers gathered into one chunk flow together with a heading between them; a tile
range always ends a chunk, because pdf-lib output cannot share a page with jsPDF output. The layout
engine knows about the same setting, so autofit predicts the document either way instead of always
measuring the continuous one.

**The preview is the generated PDF**, rendered back to canvas with pdf.js, rather than an HTML
imitation of it. What you see cannot drift from what you download.

## Deploying

Import the repository on Vercel and accept the defaults — it is a static Next.js app with no
server, no environment variables and no API routes. Vercel detects pnpm from `pnpm-lock.yaml`;
there is deliberately no second lockfile, since two of them make the package manager ambiguous.
