/**
 * Verifies the shipped parser against a real source paper.
 *
 * There is no manual-edit fallback in the app, so a silent mis-parse would
 * produce quietly wrong study material. This asserts both the shape of the
 * result and the specific spots where naive extraction goes wrong.
 *
 *   node scripts/verify-parse.mjs "Head neck 4.pdf"
 */
import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPages } from "../lib/pdf/extract.ts";
import { buildRows } from "../lib/pdf/rows.ts";
import { segment } from "../lib/pdf/segment.ts";

const file = process.argv[2] ?? "Head neck 4.pdf";

let failures = 0;
const check = (label, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    console.log(`  ok   ${label}`);
  } else {
    failures++;
    console.log(`  FAIL ${label}\n         expected ${e}\n         actual   ${a}`);
  }
};
const ok = (label, cond, detail = "") => {
  if (cond) console.log(`  ok   ${label}`);
  else { failures++; console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`); }
};

const data = new Uint8Array(readFileSync(file));
const task = pdfjs.getDocument({ data });
const doc = await task.promise;
const { header, questions } = segment(buildRows(await extractPages(doc)));
await task.destroy();

const pattern = (n) => questions.find((q) => q.number === n).options.map((o) => o.tf ?? "-").join("");
const q = (n) => questions.find((x) => x.number === n);

console.log(`\n${file} — ${doc.numPages} source pages\n`);

console.log("structure");
check("question count", questions.length, 50);
ok(
  "numbered 1..50 with no gaps",
  questions.every((x, i) => x.number === i + 1),
  questions.map((x) => x.number).join(","),
);
const badOptions = questions.filter((x) => x.options.map((o) => o.letter).join("") !== "abcde");
ok(
  "every question has exactly options a-e",
  badOptions.length === 0,
  badOptions.map((b) => `Q${b.number}:${b.options.map((o) => o.letter).join("")}`).join(" "),
);

console.log("\nquestion kinds");
const tf = questions.filter((x) => x.kind === "tf").map((x) => x.number);
const mcq = questions.filter((x) => x.kind === "mcq").map((x) => x.number);
check("true/false range", [tf[0], tf.at(-1), tf.length], [1, 25, 25]);
check("single-best-answer range", [mcq[0], mcq.at(-1), mcq.length], [26, 50, 25]);
ok(
  "every T/F question has all 5 markers",
  questions.filter((x) => x.kind === "tf").every((x) => x.options.every((o) => o.tf)),
);
ok(
  "every MCQ has an answer and no stray markers",
  questions.filter((x) => x.kind === "mcq").every((x) => x.mcqAnswer && x.options.every((o) => !o.tf)),
);

console.log("\nanswer spot-checks");
check("Q1 pattern", pattern(1), "TFFTF");
check("Q2 pattern", pattern(2), "FFTTF");
check("Q6 pattern (marker welded onto text by other extractors)", pattern(6), "FFTTT");
check("Q11 pattern (markers desynced from options by other extractors)", pattern(11), "TFTTF");
check("Q26 answer", q(26).mcqAnswer, "C");
check("Q35 answer", q(35).mcqAnswer, "D");
check("Q50 answer", q(50).mcqAnswer, "C");

console.log("\nwrapped-text reassembly");
check(
  "Q6 option e (wraps two lines, marker centred between them)",
  q(6).options[4],
  { letter: "e", text: "Parasympathetic,sympa and sensory supply of parotid gland through auriculotemporal nerve", tf: "T" },
);
ok(
  "Q4 stem reassembled across its line break",
  q(4).stem === "Branches of maxillary artery pass through bony foramina and fissure-",
  q(4).stem,
);
ok(
  "Q27 stem reassembled across three lines",
  q(27).stem.startsWith("A 35-year-old female patient") && q(27).stem.endsWith("damage during this surgery."),
  q(27).stem,
);
ok("Q16 option d parsed despite missing space after bracket", q(16).options[3].text === "Tensor vali palatini", q(16).options[3].text);
ok("Q15 option a parsed despite leading space", q(15).options[0].text === "Cricothyroid", q(15).options[0].text);

console.log("\nheader");
check("exam", header.exam, "Head & Neck-2 (Submandibular region+ Infratemporal + Pterigopalatine fossa with TMJ, Oral cavity, Pharynx, Larynx) FCPS P-I Exam Batch Jan'26");
check("course", header.course, "FCPS P-I");
check("year", header.year, "2025 Session: July-Jan'26 FCPS P-1 Candidate");
check("centre lines", header.centre, ["GENESIS", "(Post Graduation Medical orientation Centre)"]);
ok("batch captured", typeof header.batch === "string" && header.batch.startsWith("Online FCPS P-1"), header.batch);
ok(
  "no question text leaked into the header",
  !JSON.stringify(header).includes("of 50") && !JSON.stringify(header).includes("Deep structures"),
);

console.log("\nno text loss");
ok(
  "no option text is empty",
  questions.every((x) => x.options.every((o) => o.text.trim().length > 0)),
);
ok(
  "no stem is empty",
  questions.every((x) => x.stem.trim().length > 0),
);
ok(
  "no stem still carries a question marker",
  questions.every((x) => !/\bof 50\s*\)/.test(x.stem)),
);

console.log(failures === 0 ? "\nPASS — all checks green\n" : `\nFAIL — ${failures} check(s) failed\n`);
process.exit(failures === 0 ? 0 : 1);
