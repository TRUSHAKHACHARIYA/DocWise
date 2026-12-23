import { htmlToText } from '../../../utils/htmlText';
import { DocumentParser, DocumentSection, ParseContext, ParsedDocument } from './parser.types';

/**
 * HTML parser: strips scripts/styles and extracts readable text plus
 * heading structure (h1-h6) with offsets into the extracted text.
 */
export class HtmlParser implements DocumentParser {
  readonly name = 'html';

  supports(mimeType: string): boolean {
    return (
      mimeType === 'text/html' ||
      mimeType === 'application/xhtml+xml'
    );
  }

  async parse({ buffer, fileName, mimeType }: ParseContext): Promise<ParsedDocument> {
    const page = htmlToText(buffer.toString('utf-8'));
    const headings = page.headings.map((heading) => ({ ...heading, startIndex: -1 }));
    const text = page.body.replace(/\s*\n\s*/g, '\n').replace(/[ \t]+/g, ' ').trim();

    // Resolve heading offsets against the normalized text.
    let cursor = 0;
    for (const heading of headings) {
      const idx = text.indexOf(heading.title, cursor);
      if (idx >= 0) {
        heading.startIndex = idx;
        cursor = idx + heading.title.length;
      }
    }

    const validHeadings = headings.filter(h => h.startIndex >= 0);

    return {
      text,
      fileName,
      mimeType,
      ...(validHeadings.length > 0 ? { structure: this.buildSections(text, validHeadings) } : {}),
    };
  }

  private buildSections(text: string, headings: { title: string; level: number; startIndex: number }[]) {
    const sections: DocumentSection[] = [];

    if (headings[0].startIndex > 0) {
      sections.push({
        title: '',
        level: 0,
        content: text.slice(0, headings[0].startIndex).trim(),
        startIndex: 0,
      });
    }

    headings.forEach((heading, i) => {
      const endIndex = i + 1 < headings.length ? headings[i + 1].startIndex : text.length;
      sections.push({
        title: heading.title,
        level: heading.level,
        content: text.slice(heading.startIndex + heading.title.length, endIndex).trim(),
        startIndex: heading.startIndex,
      });
    });

    return { headings, sections };
  }
}
