import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { PdfParser } from "../modules/ingestion/parsers/pdf.parser";

describe("PdfParser", () => {
  it("extracts text and pages from a real PDF", async () => {
    const buffer = readFileSync(join(__dirname, "fixtures", "contract.pdf"));
    const parsed = await new PdfParser().parse({ buffer, fileName: "contract.pdf", mimeType: "application/pdf" } as any);
    expect(parsed.pageCount).toBe(1);
    expect(parsed.pages).toHaveLength(1);
    expect(parsed.text).toContain("45 days written notice");
    expect(parsed.text).not.toMatch(/-- 1 of 1 --/);
  });
});
