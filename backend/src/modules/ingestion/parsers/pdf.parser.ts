import path from 'path';
import { logger } from '../../../utils/logger';
import { withOcr } from './ocr';
import { DocumentParser, ParseContext, ParsedDocument } from './parser.types';

// pdf-parse v2 exports a PDFParse class (v1 exported a function).
const { PDFParse } = require('pdf-parse');

// pdf.js finds its extra files only when told where they are. Without them,
// scans compressed as JPEG 2000 or JBIG2 come out blank and some Asian-language
// PDFs lose their text. They must be of the version pdf-parse itself uses.
const PDFJS = path.dirname(require.resolve('pdfjs-dist/package.json', { paths: [path.dirname(require.resolve('pdf-parse'))] }));
const openPdf = (buffer: Buffer) => new PDFParse({
  data: new Uint8Array(buffer),
  wasmUrl: `${PDFJS}/wasm/`,
  cMapUrl: `${PDFJS}/cmaps/`,
  standardFontDataUrl: `${PDFJS}/standard_fonts/`,
});

const SCANNED_PDF_MIN_CHARS = 50;
const SCANNED_PDF_MIN_CHARS_PER_PAGE = 30;
const MAX_OCR_PAGES = 25;

export function isLikelyScannedPdf(text: string, pageCount: number): boolean {
  const trimmed = text.trim();
  if (!pageCount) {
    return trimmed.length < SCANNED_PDF_MIN_CHARS;
  }

  const avgCharsPerPage = trimmed.length / pageCount;
  return (
    trimmed.length < SCANNED_PDF_MIN_CHARS ||
    avgCharsPerPage < SCANNED_PDF_MIN_CHARS_PER_PAGE
  );
}

export class PdfParser implements DocumentParser {
  readonly name = 'pdf';

  supports(mimeType: string): boolean {
    return mimeType === 'application/pdf';
  }

  async parse({ buffer, fileName }: ParseContext): Promise<ParsedDocument> {
    try {
      const parser = openPdf(buffer);
      let result: { text: string; total: number; pages: { num: number; text: string }[] };
      try {
        result = await parser.getText();
      } finally {
        await parser.destroy().catch(() => {});
      }
      const pages = result.pages.map((page: { text: string }) => page.text.trim());
      const pageCount = result.total || pages.length || 1;
      // Join pages ourselves: v2's default text includes "-- 1 of 3 --" markers.
      const text = pages.join('\n\n');

      if (isLikelyScannedPdf(text, pageCount)) {
        logger.info(`PDF appears scanned, running OCR: ${fileName}`, { pageCount });
        return await this.parseScannedPdf(buffer, fileName, pageCount);
      }

      return {
        text,
        pageCount,
        pages,
        fileName,
        mimeType: 'application/pdf',
      };
    } catch (error: any) {
      if (error.message?.includes('OCR')) {
        throw error;
      }
      throw new Error(`PDF parsing failed: ${error.message}`);
    }
  }

  private async parseScannedPdf(
    buffer: Buffer,
    fileName: string,
    estimatedPageCount: number
  ): Promise<ParsedDocument> {
    if (estimatedPageCount > MAX_OCR_PAGES) {
      throw new Error(
        `Scanned PDF has ${estimatedPageCount} pages. OCR supports up to ${MAX_OCR_PAGES} pages.`
      );
    }

    logger.info(`Starting scanned PDF OCR: ${fileName}`);
    const pages: string[] = [];
    // The same library that reads text also draws the pages. A second one
    // brings its own pdf.js version, and the two refuse to run side by side.
    const parser = openPdf(buffer);

    try {
      await withOcr(async (readText) => {
        for (let page = 1; page <= estimatedPageCount; page++) {
          logger.info(`OCR page ${page}/${estimatedPageCount} for ${fileName}`);
          // One page at a time, so a long scan doesn't fill the memory.
          const shot = await parser.getScreenshot({ partial: [page], scale: 2, imageDataUrl: false });
          pages.push((await readText(Buffer.from(shot.pages[0].data))).trim());
        }
      });

      const combinedText = pages.filter(Boolean).join('\n\n');
      if (combinedText.trim().length < 10) {
        throw new Error('OCR produced no readable text from this scanned PDF.');
      }

      return {
        text: combinedText,
        pageCount: pages.length || estimatedPageCount,
        pages,
        fileName,
        mimeType: 'application/pdf',
      };
    } catch (error: any) {
      logger.error(`Scanned PDF OCR failed for ${fileName}`, { error: error.message });
      throw new Error(`Scanned PDF OCR failed: ${error.message}`);
    } finally {
      await parser.destroy().catch(() => {});
    }
  }
}
