// The PDF viewer loads these on demand: decoders for scanned pages, and fonts
// and character maps for PDFs that don't include their own.
import { cpSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const source = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const target = path.join(import.meta.dirname, "..", "public", "pdfjs");
rmSync(target, { recursive: true, force: true });
for (const folder of ["wasm", "cmaps", "standard_fonts"]) cpSync(path.join(source, folder), path.join(target, folder), { recursive: true });
