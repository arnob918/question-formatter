/**
 * Checks the generic parsing path: convention detection, the true/false column
 * finder, multi-column page splitting and page classification.
 *
 * The synthetic checks always run and need no files. Any PDFs passed as
 * arguments are additionally reported on and lightly asserted, so real papers
 * can be checked without committing anything private:
 *
 *   node scripts/verify-generic.mjs                       # synthetic only
 *   node scripts/verify-generic.mjs a.pdf b.pdf           # plus real files
 *
 * Figure extraction is not covered here: it needs a canvas, so it is exercised
 * by the browser test instead.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPages } from "../lib/pdf/extract.ts";
import { buildRows } from "../lib/pdf/rows.ts";
import { segment } from "../lib/pdf/segment.ts";
import { detectProfile } from "../lib/pdf/profiles.ts";
import { classify, classifyPage } from "../lib/pdf/classify.ts";
import { findBands } from "../lib/pdf/columns.ts";

let failures = 0;
const ok = (label, cond, detail = "") => {
  if (cond) console.log(`  ok   ${label}`);
  else {
    failures++;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
};

// ---------------------------------------------------------------- conventions

console.log("\nconvention detection");

const edudent = [
  "(1 of 50 ) Deep structures include",
  "a) Anterior belly",
  "b) Vagus nerve",
  "c) Thyrohyoid",
  "d) Facial artery",
  "e) Intrinsic muscle",
  "(2 of 50 ) Structures lie deep",
  "a) Superior longitudinal",
  "b) Hypoglossal",
  "c) Stylohyoid",
  "d) Lingual artery",
  "e) Inferior constrictor",
  "(3 of 50 ) Regarding duct",
  "a) Length 50mm",
  "b) emerge at anterior",
  "c) Runs between",
  "d) Near anterior border",
  "e) Opens into oral cavity",
  "Correct Ans : C",
];
let profile = detectProfile(edudent);
ok("EDUDENT question pattern", profile.question?.name === "n-of-m", String(profile.question?.name));
ok("EDUDENT option pattern", profile.option?.name === "letter-paren", String(profile.option?.name));
ok("EDUDENT answer pattern", profile.answer?.name === "correct-ans", String(profile.answer?.name));

const qPrefix = [
  "Q 1: What is the function of the header and trailer of a frame?",
  "Q 2: Define frame with diagram.",
  "Q 3: Show Bit stuffing with Diagram.",
  "Q 4: Compare performance of Bit Stuffing and Byte Stuffing.",
  "Q 5: Explain the sliding window protocol.",
];
profile = detectProfile(qPrefix);
ok("open-ended `Q N:` detected", profile.question?.name === "q-prefix", String(profile.question?.name));
ok("no options invented for an open-ended paper", profile.option === null, String(profile.option?.name));

const numbered = [
  "1. Introduction",
  "2. Methods",
  "3. Results",
  "Some ordinary prose that follows the list and continues for a while here.",
];
ok(
  "a short numbered list is NOT read as questions",
  detectProfile(numbered).question === null,
  String(detectProfile(numbered).question?.name),
);

const toc = ["1. Alpha", "2. Beta", "3. Gamma", "4. Delta"];
ok(
  "a 4-entry table of contents is NOT read as questions",
  detectProfile(toc).question === null,
  String(detectProfile(toc).question?.name),
);

const dotted = [
  "1. Which structure is largest?",
  "(a) Alpha",
  "(b) Beta",
  "(c) Gamma",
  "2. Which nerve supplies it?",
  "(a) Alpha",
  "(b) Beta",
  "(c) Gamma",
  "3. Which artery feeds it?",
  "(a) Alpha",
  "(b) Beta",
  "(c) Gamma",
  "Answer: B",
];
profile = detectProfile(dotted);
ok("plain `N.` with options is read as questions", profile.question?.name === "plain-number", String(profile.question?.name));
ok("paren-wrapped options detected", profile.option?.name === "paren-wrapped", String(profile.option?.name));
ok("`Answer: X` detected", profile.answer?.name === "ans", String(profile.answer?.name));

// -------------------------------------------------------- true/false column

console.log("\ntrue/false column is found by position, not by a constant");

const tfPage = (bodyX, markerX) => {
  const items = [];
  for (let i = 0; i < 12; i++) {
    items.push({ str: `option text number ${i}`, x: bodyX, y: 700 - i * 20, width: 150, size: 10 });
    items.push({ str: i % 2 ? "T" : "F", x: markerX, y: 700 - i * 20, width: 6, size: 10 });
  }
  return items;
};

let rows = buildRows([tfPage(73, 529)], { pageWidths: [612] });
ok("Letter-width paper: markers attach", rows.every((r) => r.marker) && rows.length === 12, `${rows.filter((r) => r.marker).length}/12`);

rows = buildRows([tfPage(60, 520)], { pageWidths: [595.28] });
ok(
  "A4 paper: markers attach (the old constant 450 was Letter-only)",
  rows.every((r) => r.marker) && rows.length === 12,
  `${rows.filter((r) => r.marker).length}/12`,
);

const proseWithT = [];
for (let i = 0; i < 15; i++) {
  proseWithT.push({ str: `ordinary sentence ${i} mentioning T cells`, x: 60, y: 700 - i * 20, width: 400, size: 10 });
}
rows = buildRows([proseWithT], { pageWidths: [595.28] });
ok("prose with no marker column yields no markers", rows.every((r) => !r.marker));

// A stem carrying a right-aligned mark allocation, above an option carrying a
// marker. The annotation begins further right than anything else on the page,
// which is exactly what used to drag the old percentile test past the marker
// column and switch detection off for the whole document.
const markedUp = [];
for (let i = 0; i < 12; i++) {
  markedUp.push({ str: `${i + 1}. question stem number ${i}`, x: 73, y: 700 - i * 40, width: 150, size: 10 });
  markedUp.push({ str: "[5]", x: 560, y: 700 - i * 40, width: 14, size: 10 });
  markedUp.push({ str: `a) option text number ${i}`, x: 73, y: 680 - i * 40, width: 150, size: 10 });
  markedUp.push({ str: i % 2 ? "T" : "F", x: 529, y: 680 - i * 40, width: 6, size: 10 });
}
rows = buildRows([markedUp], { pageWidths: [612] });
ok(
  "a right-aligned annotation does not hide the marker column",
  rows.filter((r) => r.marker).length === 12,
  `${rows.filter((r) => r.marker).length}/12`,
);

// -------------------------------------------------- running headers/footers

console.log("\nrepeated running headers and footers");

const printed = (pageCount, markerX) => {
  const pages = [];
  for (let p = 1; p <= pageCount; p++) {
    const items = [];
    for (let i = 0; i < 10; i++) {
      items.push({ str: `a) option text number ${i}`, x: 47, y: 700 - i * 20, width: 150, size: 10 });
      if (markerX) items.push({ str: i % 2 ? "T" : "F", x: markerX, y: 700 - i * 20, width: 6, size: 10 });
    }
    // Right-aligned print furniture, as a browser "print to PDF" emits it.
    items.push({ str: "https://example.test/exam/question-answer-list", x: 40, y: 50, width: 278, size: 7 });
    items.push({ str: `9/14/26, 8:2${p % 10} PM`, x: 513, y: 50, width: 59, size: 7 });
    items.push({ str: `Page ${p} of ${pageCount}`, x: 529, y: 42, width: 42, size: 7 });
    pages.push(items);
  }
  return pages;
};

rows = buildRows(printed(6, 0), { pageWidths: Array(6).fill(612) });
ok(
  "footer rows are flagged, not treated as content",
  rows.filter((r) => r.furniture).length === 12 && rows.filter((r) => !r.furniture).length === 60,
  `${rows.filter((r) => r.furniture).length} furniture / ${rows.filter((r) => !r.furniture).length} content`,
);
ok(
  "no furniture text reaches a question",
  !/example\.test|Page \d+ of/.test(JSON.stringify(segment(rows).questions)),
);

rows = buildRows(printed(6, 557), { pageWidths: Array(6).fill(612) });
ok(
  "a right-aligned footer does not hide the marker column",
  rows.filter((r) => r.marker).length === 60,
  `${rows.filter((r) => r.marker).length}/60`,
);
ok(
  "the page is not split at the gap in front of the marker column",
  rows.filter((r) => !r.furniture).every((r) => r.text.startsWith("a) option")),
);

rows = buildRows(printed(2, 0), { pageWidths: [612, 612] });
ok(
  "two pages are too few to call a repeated line furniture",
  rows.every((r) => !r.furniture),
  `${rows.filter((r) => r.furniture).length} flagged`,
);

// ------------------------------------------------------------ column bands

console.log("\nmulti-column source pages");

const twoColumn = [];
for (let i = 0; i < 20; i++) {
  twoColumn.push({ str: `left column line ${i}`, x: 50, y: 760 - i * 18, width: 200, size: 10 });
  twoColumn.push({ str: `right column line ${i}`, x: 320, y: 760 - i * 18, width: 200, size: 10 });
}
const bands = findBands(
  twoColumn.map((it) => ({ x: it.x, width: it.width, y: it.y })),
  595.28,
);
ok("two bands found in a two-column page", bands.length === 2, JSON.stringify(bands));

rows = buildRows([twoColumn], { pageWidths: [595.28] });
ok("rows are not welded across the gutter", rows.length === 40, `${rows.length} rows`);
ok(
  "left column is read before right",
  rows[0].text.startsWith("left") && rows[20].text.startsWith("right"),
  `${rows[0].text} / ${rows[20].text}`,
);
ok("no row mixes both columns", rows.every((r) => !(r.text.includes("left") && r.text.includes("right"))));

const oneColumn = [];
for (let i = 0; i < 20; i++) {
  oneColumn.push({ str: `full width line number ${i} of the paragraph`, x: 60, y: 760 - i * 18, width: 460, size: 10 });
}
ok(
  "a single-column page is left as one band",
  findBands(oneColumn.map((it) => ({ x: it.x, width: it.width, y: it.y })), 595.28).length === 1,
);

// ---------------------------------------------------------- classification

console.log("\npage classification");

const feature = (o) => ({ page: 1, textChars: 0, questionMarkers: 0, medianTextSize: 10, ...o });
ok("dense question page -> questions", classifyPage(feature({ textChars: 3000, questionMarkers: 5 })) === "questions");
ok(
  "sparse page with question markers -> questions (diagrams travel inline)",
  classifyPage(feature({ textChars: 120, questionMarkers: 4 })) === "questions",
);
ok("dense page, no markers -> prose", classifyPage(feature({ textChars: 3000 })) === "prose");
ok("lecture slide (sparse) -> tile", classifyPage(feature({ textChars: 350 })) === "tile");
ok("big-type slide, plenty of text -> tile", classifyPage(feature({ textChars: 900, medianTextSize: 24 })) === "tile");
ok("photo page (no text) -> tile", classifyPage(feature({ textChars: 5 })) === "tile");

const runs = classify([
  feature({ page: 1, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 2, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 3, textChars: 200 }),
  feature({ page: 4, textChars: 200 }),
  feature({ page: 5, textChars: 200 }),
]);
ok("runs collapse to page ranges", runs.length === 2, JSON.stringify(runs));
ok("first run is the question pages", runs[0]?.from === 1 && runs[0]?.to === 2 && runs[0]?.mode === "questions");
ok("second run is the tiled pages", runs[1]?.from === 3 && runs[1]?.to === 5 && runs[1]?.mode === "tile");

const smoothed = classify([
  feature({ page: 1, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 2, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 3, textChars: 300, questionMarkers: 0 }),
  feature({ page: 4, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 5, textChars: 3000, questionMarkers: 4 }),
]);
ok(
  "one thin page inside a question paper does not split the run",
  smoothed.length === 1 && smoothed[0].mode === "questions",
  JSON.stringify(smoothed),
);

const straggler = classify([
  feature({ page: 1, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 2, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 3, textChars: 3000, questionMarkers: 4 }),
  // An answer that spilled onto a page of its own, which is already carried by
  // the re-flowed text: tiling it would reprint a whole sheet to show one line.
  feature({ page: 4, textChars: 15 }),
]);
ok(
  "a last page holding one spilled-over line does not become its own tile",
  straggler.length === 1 && straggler[0].mode === "questions",
  JSON.stringify(straggler),
);

const appendix = classify([
  feature({ page: 1, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 2, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 3, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 4, textChars: 350 }),
]);
ok(
  "a last page with real content of its own still tiles",
  appendix.length === 2 && appendix[1].mode === "tile",
  JSON.stringify(appendix),
);

const openingPages = classify([
  feature({ page: 1, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 2, textChars: 3000, questionMarkers: 4 }),
  feature({ page: 3, textChars: 200 }),
  feature({ page: 4, textChars: 200 }),
  feature({ page: 5, textChars: 200 }),
]);
ok(
  "the opening pages are not swallowed by what follows them",
  openingPages.length === 2 && openingPages[0].mode === "questions" && openingPages[0].to === 2,
  JSON.stringify(openingPages),
);

// -------------------------------------------------------------- real files

const files = process.argv.slice(2).filter((f) => existsSync(f));
if (files.length > 0) {
  console.log("\nreal documents");
  for (const file of files) {
    const data = new Uint8Array(readFileSync(file));
    const task = pdfjs.getDocument({ data });
    const doc = await task.promise;
    const pages = await extractPages(doc);

    const widths = [];
    for (let n = 1; n <= doc.numPages; n++) {
      widths.push((await doc.getPage(n)).getViewport({ scale: 1 }).width);
    }
    const started = performance.now();
    const allRows = buildRows(pages, { pageWidths: widths });
    const result = segment(allRows);

    const questionRe = result.profile.question?.re ?? null;
    const features = [];
    for (let page = 1; page <= doc.numPages; page++) {
      // Measured over content rows, as lib/pdf/parse.ts does, so furniture counts
      // for nothing here either.
      const content = allRows.filter((r) => r.page === page && !r.furniture);
      const sizes = content.map((r) => r.size).filter((v) => v > 0).sort((a, b) => a - b);
      features.push({
        page,
        textChars: content.reduce((s, r) => s + r.text.length, 0),
        questionMarkers: questionRe ? content.filter((r) => questionRe.test(r.text)).length : 0,
        medianTextSize: sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0,
      });
    }
    const fileRuns = classify(features);
    const elapsed = performance.now() - started;
    await task.destroy();

    const summary = fileRuns
      .slice(0, 6)
      .map((r) => `${r.from}${r.to > r.from ? `-${r.to}` : ""}:${r.mode}`)
      .join(" ");
    const modes = new Set(fileRuns.map((r) => r.mode));

    console.log(`\n  ${basename(file)} — ${doc.numPages}pp, ${widths[0].toFixed(0)}pt wide, parsed in ${elapsed.toFixed(0)}ms`);
    console.log(`    profile: question=${result.profile.question?.name ?? "-"} option=${result.profile.option?.name ?? "-"} answer=${result.profile.answer?.name ?? "-"}`);
    console.log(`    questions=${result.questions.length} prose=${result.prose.length} kinds=${[...new Set(result.questions.map((q) => q.kind))].join(",") || "-"}`);
    console.log(`    runs (${fileRuns.length}): ${summary}${fileRuns.length > 6 ? " …" : ""}`);
    console.log(`    modes present: ${[...modes].join(", ")}`);

    ok(`    ${basename(file)}: produced something usable`, result.questions.length > 0 || result.prose.length > 0 || modes.has("tile"));
    ok(`    ${basename(file)}: classification under 20s`, elapsed < 20000, `${elapsed.toFixed(0)}ms`);
  }
} else {
  console.log("\nreal documents: none given (pass PDF paths to include them)");
}

console.log(failures === 0 ? "\nPASS — all checks green\n" : `\nFAIL — ${failures} check(s) failed\n`);
process.exit(failures === 0 ? 0 : 1);
