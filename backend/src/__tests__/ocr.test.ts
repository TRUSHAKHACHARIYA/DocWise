import { readFileSync } from "fs";
import path from "path";
import { expect, it } from "vitest";
import { PdfParser } from "../modules/ingestion/parsers/pdf.parser";
import { ImageParser } from "../modules/ingestion/parsers/image.parser";

// The second file's page is a JPEG 2000 image, as many scanners produce.
it.each(["scanned.pdf", "scanned-jpeg2000.pdf"])("reads a scanned PDF (%s)", async (file) => {
  const buffer = readFileSync(path.join(__dirname, "fixtures", file));
  const parsed = await new PdfParser().parse({ buffer, fileName: "scanned.pdf", mimeType: "application/pdf" });
  expect(parsed.text).toContain("4500 dollars");
}, 60_000);

// Without an error handler tesseract.js throws outside the promise, which
// ended the whole server process.
it("rejects a damaged image instead of crashing the process", async () => {
  const buffer = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("not really a png")]);
  await expect(new ImageParser().parse({ buffer, fileName: "broken.png", mimeType: "image/png" })).rejects.toThrow(/OCR failed/);
}, 60_000);
