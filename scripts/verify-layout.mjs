/**
 * Exercises the real layout engine against a real paper and reports the page
 * counts each configuration produces, plus overflow/regression assertions.
 *
 *   node scripts/verify-layout.mjs "Head neck 4.pdf" [--write outdir]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPages } from "../lib/pdf/extract.ts";
import { buildRows } from "../lib/pdf/rows.ts";
import { makePaper, segment } from "../lib/pdf/segment.ts";
import { DEFAULT_SETTINGS, defaultFilter } from "../lib/settings.ts";
import { layout } from "../lib/render/layout.ts";
import { autofit } from "../lib/render/autofit.ts";

const file = process.argv[2] ?? "Head neck 4.pdf";
const standardFontDataUrl = fileURLToPath(new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url));
const writeIdx = process.argv.indexOf("--write");
const outDir = writeIdx === -1 ? null : process.argv[writeIdx + 1];

let failures = 0;
const ok = (label, cond, detail = "") => {
  if (cond) console.log(`  ok   ${label}`);
  else { failures++; console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`); }
};

const data = new Uint8Array(readFileSync(file));
const task = pdfjs.getDocument({ data });
const doc = await task.promise;
const sourcePages = doc.numPages;
const parsed = segment(buildRows(await extractPages(doc)));
await task.destroy();

const paper = { ...makePaper(file.replace(/\.pdf$/i, ""), parsed, sourcePages), filter: defaultFilter({ questions: parsed.questions }) };
const papers = [paper];
const S = (o) => ({ ...DEFAULT_SETTINGS, ...o });

console.log(`\n${file} — source ${sourcePages} pages, ${parsed.questions.length} questions\n`);
console.log("page count by configuration (A4, narrow margins, 7.5pt)");
const grid = [];
for (const optionLayout of ["lines", "runon"]) {
  const row = [];
  for (const columns of [1, 2, 3, 4, 5]) {
    const t0 = performance.now();
    const r = layout(papers, S({ columns, optionLayout }));
    row.push({ columns, pages: r.pageCount, ms: performance.now() - t0 });
  }
  grid.push({ optionLayout, row });
  console.log(`  ${optionLayout.padEnd(6)} ${row.map((c) => `${c.columns}col:${String(c.pages).padStart(2)}p`).join("  ")}`);
}
const slowest = Math.max(...grid.flatMap((g) => g.row.map((c) => c.ms)));
console.log(`  slowest single layout pass: ${slowest.toFixed(1)}ms`);

console.log("\nassertions");
const lines1 = grid[0].row[0].pages;
const lines2 = grid[0].row[1].pages;
const runon3 = grid[1].row[2].pages;
ok("1 column is the longest configuration", lines1 === Math.max(...grid.flatMap((g) => g.row.map((c) => c.pages))));
ok(`2 columns beats the ${sourcePages}-page original`, lines2 < sourcePages, `${lines2}p`);
ok("more columns never increases page count (lines)", grid[0].row.every((c, i, a) => i === 0 || c.pages <= a[i - 1].pages));
ok("more columns never increases page count (run-on)", grid[1].row.every((c, i, a) => i === 0 || c.pages <= a[i - 1].pages));
ok("run-on is never longer than one-per-line at equal columns", grid[1].row.every((c, i) => c.pages <= grid[0].row[i].pages));
ok("layout pass is fast enough for live preview (<50ms)", slowest < 50, `${slowest.toFixed(1)}ms`);

console.log("\nmonotonicity of font size (required for autofit's binary search)");
let monotone = true;
let prev = Infinity;
const ladder = [];
for (let pt = 5; pt <= 11.001; pt += 0.25) {
  const p = layout(papers, S({ fontSize: Number(pt.toFixed(2)) })).pageCount;
  ladder.push(p);
  if (p < prev - 1e-9 && p > prev) monotone = false;
  if (p < prev) prev = p; else if (p > prev) { prev = p; }
}
ok("page count is non-decreasing as font size grows", ladder.every((p, i, a) => i === 0 || p >= a[i - 1]), ladder.join(","));

console.log("\nautofit");
for (const target of [1, 2, 3, 4]) {
  const r = autofit(papers, DEFAULT_SETTINGS, target);
  const verify = layout(papers, S({ fontSize: r.fontSize })).pageCount;
  ok(
    `target ${target}p -> ${r.fontSize}pt gives ${verify}p${r.achieved ? "" : " (unreachable, floored)"}`,
    r.achieved ? verify <= target && verify === r.pageCount : true,
  );
  if (r.achieved && r.fontSize < 11) {
    const bigger = layout(papers, S({ fontSize: r.fontSize + 0.25 })).pageCount;
    ok(`  ...and ${r.fontSize + 0.25}pt would overflow (${bigger}p) — size is maximal`, bigger > target);
  }
}

console.log("\nfilters");
const mcqOnly = [{ ...paper, filter: { ...paper.filter, includeTf: false } }];
const tfOnly = [{ ...paper, filter: { ...paper.filter, includeMcq: false } }];
ok("MCQ-only keeps 25 questions", layout(mcqOnly, DEFAULT_SETTINGS).questionCount === 25);
ok("T/F-only keeps 25 questions", layout(tfOnly, DEFAULT_SETTINGS).questionCount === 25);
ok("range 1-10 keeps 10 questions", layout([{ ...paper, filter: { ...paper.filter, to: 10 } }], DEFAULT_SETTINGS).questionCount === 10);
ok("empty selection still yields a valid document", layout([{ ...paper, filter: { ...paper.filter, includeTf: false, includeMcq: false } }], DEFAULT_SETTINGS).pageCount === 1);

console.log("\nmerge");
const two = [paper, { ...paper, id: "paper-2", name: "Second paper" }];
const merged = layout(two, DEFAULT_SETTINGS);
ok("two papers double the question count", merged.questionCount === 100);
ok("two papers need more pages than one", merged.pageCount > layout(papers, DEFAULT_SETTINGS).pageCount);

console.log("\nextremes (must not throw or hang)");
for (const cfg of [
  { columns: 5, fontSize: 5, margin: "narrow" },
  { columns: 5, fontSize: 11, margin: "wide" },
  { columns: 1, fontSize: 11, margin: "wide", paper: "letter" },
  { columns: 4, fontSize: 5, optionLayout: "runon", lineSpacing: 1.6 },
]) {
  const r = layout(papers, S(cfg));
  ok(`${JSON.stringify(cfg)} -> ${r.pageCount}p`, r.pageCount > 0 && Number.isFinite(r.pageCount));
}

console.log("\ncontent preservation (re-extract the generated PDF and compare)");
// Strongest guarantee that the output is "the same content, fewer pages".
// Whitespace is stripped from both sides before comparing so that column
// breaks, line wraps and mid-word breaks in narrow columns cannot cause a
// false mismatch.
const squash = (s) => s.replace(/\s+/g, "").toLowerCase();

for (const cfg of [
  { columns: 2, optionLayout: "lines" },
  { columns: 3, optionLayout: "runon" },
  { columns: 5, optionLayout: "runon", fontSize: 5.5 },
]) {
  const result = layout(papers, S(cfg));
  const bytes = new Uint8Array(result.doc.output("arraybuffer"));
  const outTask = pdfjs.getDocument({ data: bytes, standardFontDataUrl });
  const outDoc = await outTask.promise;
  const outPages = await extractPages(outDoc);
  await outTask.destroy();

  const haystack = squash(outPages.flat().map((i) => i.str).join(" "));
  const missing = [];
  let markerCount = 0;

  for (const q of parsed.questions) {
    if (!haystack.includes(squash(q.stem))) missing.push(`Q${q.number} stem`);
    for (const o of q.options) {
      if (!haystack.includes(squash(o.text))) missing.push(`Q${q.number}${o.letter}`);
      if (o.tf) markerCount++;
    }
    if (q.mcqAnswer && !haystack.includes(squash(`Ans:${q.mcqAnswer}`))) {
      missing.push(`Q${q.number} answer`);
    }
  }

  const label = `${cfg.columns}col/${cfg.optionLayout}@${cfg.fontSize ?? DEFAULT_SETTINGS.fontSize}pt -> ${result.pageCount}p`;
  ok(`${label}: all 50 stems, 250 options and 25 answers present`, missing.length === 0, missing.slice(0, 8).join(" "));
  ok(`${label}: all 125 T/F markers rendered`, countMarkers(outPages) === 125, `found ${countMarkers(outPages)}`);
  void markerCount;
}

function countMarkers(pages) {
  // Markers are their own token in both layouts: a separate right-aligned draw
  // in one-per-line mode, and a space-delimited token in run-on mode. Counting
  // whole tokens rather than matching within a run is what makes this correct
  // when a wrap pushes a marker to the start of a line. No option text in this
  // format is a bare "T" or "F" (the roman-numeral options are V/VIII/IX/X/II).
  return pages
    .flat()
    .map((i) => i.str)
    .join(" ")
    .split(/\s+/)
    .filter((t) => t === "T" || t === "F").length;
}

console.log("\ntiming");
{
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) layout(papers, DEFAULT_SETTINGS);
  const perDraw = (performance.now() - t0) / 10;
  const t1 = performance.now();
  autofit(papers, DEFAULT_SETTINGS, 2);
  const fitMs = performance.now() - t1;
  console.log(`  full layout (warm): ${perDraw.toFixed(1)}ms    autofit sweep: ${fitMs.toFixed(1)}ms`);
  ok("warm layout under 30ms", perDraw < 30, `${perDraw.toFixed(1)}ms`);
  ok("autofit under 150ms", fitMs < 150, `${fitMs.toFixed(1)}ms`);
}

if (outDir) {
  for (const [name, cfg] of [
    ["1col-lines", { columns: 1 }],
    ["2col-lines", { columns: 2 }],
    ["3col-runon", { columns: 3, optionLayout: "runon" }],
    ["5col-runon-tiny", { columns: 5, optionLayout: "runon", fontSize: 5.5 }],
  ]) {
    const r = layout(papers, S(cfg));
    const out = `${outDir}/${name}.pdf`;
    writeFileSync(out, Buffer.from(r.doc.output("arraybuffer")));
    console.log(`  wrote ${out} (${r.pageCount}p)`);
  }
}

console.log(failures === 0 ? "\nPASS — all checks green\n" : `\nFAIL — ${failures} check(s) failed\n`);
process.exit(failures === 0 ? 0 : 1);
