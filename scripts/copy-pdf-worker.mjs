/**
 * Copies the pdf.js worker into /public.
 *
 * pdf.js needs its worker as a separately-loadable file. Resolving it through
 * the app's bundler graph is brittle across bundler versions, so it is served
 * as a plain static asset and referenced by URL in lib/pdf/parse.ts.
 * Runs automatically on install, dev and build.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = dirname(dirname(fileURLToPath(import.meta.url)));

const source = join(dirname(require.resolve("pdfjs-dist/package.json")), "build", "pdf.worker.min.mjs");
const target = join(root, "public", "pdf.worker.min.mjs");

mkdirSync(join(root, "public"), { recursive: true });
copyFileSync(source, target);
console.log(`copied pdf.js worker -> public/pdf.worker.min.mjs`);
