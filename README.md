# Question Formatter

Re-flows exam question papers into far fewer pages so they are cheap to print, without changing a
word of the content. Everything runs in the browser — no upload leaves the device.

A typical 50-question paper that prints on **10 pages** comes out at **3 pages** in two columns, or
**2 pages** in three columns with run-on options.

## Why the original is so long

Measured from a real source paper:

- Body text stops around x=450 on a 612pt-wide page. Over a quarter of every page is empty margin,
  used only to park a single `T`/`F` glyph out at x=529.
- The line pitch is 19.5pt for ~10pt text, close to double-spaced.
- Every option gets a full-width line no matter how short, so `d) X` and `e) II` each burn one.
- A ~140pt masthead sits on page 1.

The app rebuilds the page from the parsed content instead of scaling the original down, so the text
stays sharp vector type at whatever size you choose.

## Using it

1. Upload one or more question papers.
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
| **Several papers** | merge into one booklet, with per-paper headings and optional renumbering |

Appearance settings persist in the browser; the per-file question filters belong to the upload.

## Supported format

Papers in the EDUDENT layout: `(1 of 50 )` question markers, options `a)`–`e)`, a right-hand `T`/`F`
column on true/false questions, and `Correct Ans : X` on single-best-answer questions. English text,
no images.

There is no manual correction step, so `pnpm verify:parse` is what guards against a silent
mis-parse. Run it against any new paper you are unsure of.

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
pnpm verify                          # typecheck + both suites, needs a sample paper
pnpm verify:parse  "paper.pdf"
pnpm verify:layout "paper.pdf" --write ./out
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

`--write` also emits sample PDFs so you can look at them.

## How it works

```
lib/pdf/extract.ts   pdf.js text runs -> positioned items
lib/pdf/rows.ts      items -> visual lines, split into body text and T/F marker
lib/pdf/segment.ts   lines -> header fields + questions
lib/render/measure.ts   size-independent text width cache + word wrap
lib/render/layout.ts    pure: (papers, settings) -> jsPDF document + page count
lib/render/autofit.ts   binary search over font size for a target page count
```

Two decisions carry most of the design:

**Parsing works from coordinates, not reconstructed lines.** Every `T`/`F` marker sits at exactly
x=529.5 while the widest body run starts at x=273.7, so a threshold at x=450 separates them with a
large margin. Line-based extraction gets this paper wrong in several places; coordinates do not.
Markers attach to whichever option is open in reading order rather than by matching y, because a
wrapped option's marker is centred between its two lines and matches neither.

**The layout engine is a pure function.** No DOM, no React. That is what makes autofit affordable —
it runs a full layout per probe — and it is what the verification scripts drive directly. Autofit
skips drawing entirely (`measureOnly`), since `doc.text` dominates a pass and only the page count is
needed.

**The preview is the generated PDF**, rendered back to canvas with pdf.js, rather than an HTML
imitation of it. What you see cannot drift from what you download.

## Deploying

Import the repository on Vercel and accept the defaults — it is a static Next.js app with no
server, no environment variables and no API routes. Vercel detects pnpm from `pnpm-lock.yaml`;
there is deliberately no second lockfile, since two of them make the package manager ambiguous.
