import { prisma } from '../utils/prisma';
import { accessibleDocumentWhere } from './workspaceAccess';
import { getSimpleLLMResponse } from './llm';

/**
 * One-click document summaries and multi-document briefings.
 * The model only sees numbered passages ([S1], [S2], ...) and must cite them;
 * citations are mapped back to the real passage text, document and page, and
 * any number that doesn't exist is dropped rather than shown.
 */
export interface Citation {
  title: string;
  excerpt: string;
  page?: number;
  documentId: string;
}

export interface CitedPoint {
  text: string;
  sources: Citation[];
}

export interface DocumentSummary {
  overview: string;
  keyPoints: CitedPoint[];
  generatedAt: string;
}

export interface Briefing {
  title: string;
  overview: string;
  sections: { heading: string; points: CitedPoint[] }[];
  documents: { id: string; name: string }[];
  generatedAt: string;
}

interface Passage {
  documentId: string;
  docName: string;
  text: string;
  page?: number;
}

const PASSAGE_CHARS = 900;

/** A problem the user can act on; its message is safe to show. */
export class BriefingInputError extends Error {}

/** Pick up to `max` chunks spread evenly through the document. */
export function spread<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = items.length / max;
  return Array.from({ length: max }, (_, i) => items[Math.floor(i * step)]);
}

async function loadPassages(userId: string, documentIds: string[], perDocument: number): Promise<{ passages: Passage[]; documents: { id: string; name: string }[] }> {
  const docs = await prisma.document.findMany({
    where: { AND: [{ id: { in: documentIds }, status: 'READY' }, accessibleDocumentWhere(userId)] },
    select: { id: true, name: true, chunks: { select: { text: true, pageNumber: true, startIndex: true }, orderBy: { startIndex: 'asc' } } },
  });
  if (docs.length === 0) throw new BriefingInputError('No ready documents to work with. Wait until processing has finished.');
  const passages = docs.flatMap((d) =>
    spread(d.chunks, perDocument).map((c) => ({
      documentId: d.id,
      docName: d.name,
      text: c.text.replace(/\s+/g, ' ').trim().slice(0, PASSAGE_CHARS),
      page: c.pageNumber ?? undefined,
    })),
  );
  if (passages.length === 0) throw new BriefingInputError('These documents have no readable text yet.');
  return { passages, documents: docs.map((d) => ({ id: d.id, name: d.name })) };
}

function numbered(passages: Passage[]): string {
  return passages.map((p, i) => `[S${i + 1}] (${p.docName}${p.page ? `, p. ${p.page}` : ''})\n${p.text}`).join('\n\n');
}

function cite(passages: Passage[], refs: unknown): Citation[] {
  const nums = Array.isArray(refs) ? refs : [];
  const seen = new Set<number>();
  const out: Citation[] = [];
  for (const r of nums) {
    const n = typeof r === 'number' ? r : parseInt(String(r).replace(/\D/g, ''), 10);
    const p = passages[n - 1];
    if (!p || seen.has(n)) continue;
    seen.add(n);
    out.push({ title: p.docName, excerpt: p.text, page: p.page, documentId: p.documentId });
  }
  return out;
}

export function parseJson(raw: string): any | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

function toPoints(passages: Passage[], items: unknown): CitedPoint[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((it: any) => ({ text: String(it?.text ?? it?.point ?? '').trim(), sources: cite(passages, it?.sources) }))
    .filter((p) => p.text);
}

const CITE_RULES = 'Use ONLY the numbered passages. Every point must cite the passage numbers it relies on in "sources" (e.g. [1, 4]). Do not invent facts. Return valid JSON only.';

export async function summarizeDocument(userId: string, documentId: string): Promise<DocumentSummary> {
  const { passages } = await loadPassages(userId, [documentId], 24);
  const system = `You summarise a document for a busy professional. ${CITE_RULES}
Shape: {"overview": "3-5 sentence plain-language summary", "keyPoints": [{"text": "one key fact, obligation, date, amount or risk", "sources": [1]}]}
Give 4-8 key points.`;
  const raw = await getSimpleLLMResponse(system, [{ role: 'user', content: numbered(passages) }], 1500);
  const parsed = parseJson(raw);
  return {
    overview: String(parsed?.overview ?? raw).trim(),
    keyPoints: toPoints(passages, parsed?.keyPoints),
    generatedAt: new Date().toISOString(),
  };
}

export async function createBriefing(userId: string, documentIds: string[], topic?: string): Promise<Briefing> {
  const perDocument = Math.max(6, Math.floor(30 / documentIds.length));
  const { passages, documents } = await loadPassages(userId, documentIds, perDocument);
  const focus = topic ? `The briefing is about: ${topic}.` : 'Cover what a decision-maker needs to know across these documents.';
  const system = `You write a briefing across several documents. ${focus} ${CITE_RULES}
Shape: {"title": "short title", "overview": "2-4 sentences", "sections": [{"heading": "theme", "points": [{"text": "finding, noting which document it is from and any differences between documents", "sources": [1, 7]}]}]}
Use 2-5 sections with 2-5 points each.`;
  const raw = await getSimpleLLMResponse(system, [{ role: 'user', content: numbered(passages) }], 2500);
  const parsed = parseJson(raw);
  const sections = Array.isArray(parsed?.sections)
    ? parsed.sections
        .map((s: any) => ({ heading: String(s?.heading ?? '').trim() || 'Findings', points: toPoints(passages, s?.points) }))
        .filter((s: { points: CitedPoint[] }) => s.points.length)
    : [];
  return {
    title: String(parsed?.title ?? topic ?? 'Briefing').trim(),
    overview: String(parsed?.overview ?? raw).trim(),
    sections,
    documents,
    generatedAt: new Date().toISOString(),
  };
}
