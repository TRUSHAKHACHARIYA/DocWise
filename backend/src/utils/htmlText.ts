import { Parser } from 'htmlparser2';

export interface HtmlText {
  title: string;
  /** All readable text on the page. */
  body: string;
  /** Text inside <main> and inside <article>, when the page has them. */
  main: string;
  article: string;
  headings: { title: string; level: number }[];
}

const NOT_READABLE = ['script', 'style', 'noscript', 'template', 'iframe', 'svg'];
// Elements that start a new line; without this, "<p>One</p><p>Two</p>" would
// read "OneTwo".
const BLOCKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'form',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tr', 'ul',
]);

// Real pages nest a few dozen levels deep. The parser slows down sharply with
// depth, so a page built to stall the server is only read up to this point.
const MAX_DEPTH = 5000;

/**
 * Reads the text of an HTML page in one pass. No document tree is built, so a
 * huge page can't use up the memory or the call stack.
 */
export function htmlToText(html: string, skip: string[] = []): HtmlText {
  const skipped = new Set([...NOT_READABLE, ...skip]);
  const text = { title: [] as string[], body: [] as string[], main: [] as string[], article: [] as string[] };
  const depth: Record<string, number> = { skipped: 0, title: 0, main: 0, article: 0 };
  const headings: HtmlText['headings'] = [];
  let open = 0;
  let tooDeep = false;
  let heading: { level: number; parts: string[] } | null = null;

  const write = (part: string) => {
    if (depth.skipped) return;
    if (depth.title) { text.title.push(part); return; }
    text.body.push(part);
    if (depth.main) text.main.push(part);
    if (depth.article) text.article.push(part);
    heading?.parts.push(part);
  };

  const parser = new Parser({
    onopentag(name) {
      if (++open > MAX_DEPTH) { tooDeep = true; parser.pause(); return; }
      if (skipped.has(name)) depth.skipped++;
      if (name === 'title' || name === 'main' || name === 'article') depth[name]++;
      if (BLOCKS.has(name)) write('\n');
      if (name === 'td' || name === 'th') write(' ');
      if (/^h[1-6]$/.test(name) && !depth.skipped) heading = { level: Number(name[1]), parts: [] };
    },
    ontext(part) { if (!tooDeep) write(part); },
    onclosetag(name) {
      open--;
      if (tooDeep) return;
      if (/^h[1-6]$/.test(name) && heading) {
        const title = heading.parts.join('').replace(/\s+/g, ' ').trim();
        if (title) headings.push({ title, level: heading.level });
        heading = null;
      }
      if (BLOCKS.has(name)) write('\n');
      if (skipped.has(name)) depth.skipped--;
      if (name === 'title' || name === 'main' || name === 'article') depth[name]--;
    },
  }, { decodeEntities: true });
  parser.write(html);
  if (!tooDeep) parser.end();

  return {
    title: text.title.join('').replace(/\s+/g, ' ').trim(),
    body: text.body.join(''),
    main: text.main.join(''),
    article: text.article.join(''),
    headings,
  };
}
