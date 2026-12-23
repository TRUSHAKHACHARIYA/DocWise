import { queryVectors, VectorMetadata } from './vectorStore';
import { embedQuery } from '../modules/embeddings';
import { rerankChunks } from './reranker';
import { logger } from '../utils/logger';
import { prisma } from '../utils/prisma';

export interface RetrievedChunk {
  text: string;
  documentId: string;
  documentName: string;
  score: number;
  page?: number;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'of', 'to', 'in', 'on', 'for', 'and', 'or', 'but', 'if', 'then',
  'what', 'which', 'who', 'whom', 'whose', 'how', 'why', 'when', 'where',
  'does', 'do', 'did', 'doing', 'can', 'could', 'should', 'would', 'will', 'shall',
  'with', 'without', 'this', 'that', 'these', 'those', 'it', 'its', 'as', 'by',
  'has', 'have', 'had', 'not', 'no', 'yes', 'you', 'your', 'i', 'we', 'me', 'my', 'about',
]);

/**
 * Pulls out the significant, searchable words from a question. The keyword
 * leg of hybrid search matches on these instead of the raw question text,
 * since requiring a chunk to contain the entire question verbatim (the
 * previous behavior) matches almost nothing in practice.
 */
export function extractKeywords(question: string, max = 8): string[] {
  const words = question
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));

  return Array.from(new Set(words)).slice(0, max);
}

const RANK_FUSION_K = 60;
const KEYWORD_CANDIDATES = 1000;
const KEYWORD_RESULTS = 20;

/** Crude stemming, so "terminate" finds "termination" and "fees" finds "fee". */
export function stem(word: string): string {
  const stripped = word.replace(/(ations?|ments?|ings?|ies|ed|es|e|s|y)$/, '');
  return stripped.length >= 3 ? stripped : word;
}

/**
 * Ranks passages by how many of the question's words they contain, weighting
 * rare words ("deposit") above ones that appear everywhere ("agreement").
 */
async function keywordSearch(userId: string, question: string, documentIds?: string[]) {
  const stems = Array.from(new Set(extractKeywords(question, 12).map(stem)));
  if (stems.length === 0) return [];

  const candidates = await prisma.chunk.findMany({
    where: {
      // Explicit (access-checked) documents may belong to other users.
      ...(documentIds?.length ? { documentId: { in: documentIds } } : { userId }),
      OR: stems.map((s) => ({ text: { contains: s, mode: 'insensitive' as const } })),
    },
    take: KEYWORD_CANDIDATES,
    select: { text: true, documentId: true, pageNumber: true },
  });

  // Match whole words by their stem: "rent" must not match "current".
  const passages = candidates.map((c) => ({
    ...c,
    stems: new Set((c.text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map(stem)),
  }));
  const weight = new Map(stems.map((s) => {
    const found = passages.filter((p) => p.stems.has(s)).length;
    return [s, Math.log(1 + passages.length / (1 + found))];
  }));

  return passages
    .map((p) => ({ ...p, score: stems.reduce((sum, s) => sum + (p.stems.has(s) ? weight.get(s)! : 0), 0) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, KEYWORD_RESULTS);
}

/**
 * Given a user question and a namespace (userId), 
 * returns the most relevant text chunks from the indexed documents.
 */
async function semanticSearch(userId: string, question: string, topK: number, documentIds?: string[]) {
  const questionEmbedding = await embedQuery(question);
  const queryTopK = documentIds?.length ? topK * 3 : 20;
  // Vectors live in the uploader's namespace. When specific documents are
  // requested (callers check access first, e.g. workspace-shared documents),
  // search each owner's namespace restricted to that owner's documents.
  let vectorMatches: Awaited<ReturnType<typeof queryVectors>>;
  if (documentIds?.length) {
    const owners = await prisma.document.findMany({ where: { id: { in: documentIds } }, select: { id: true, userId: true } });
    const byOwner = new Map<string, string[]>();
    owners.forEach((d) => byOwner.set(d.userId, [...(byOwner.get(d.userId) ?? []), d.id]));
    const perOwner = await Promise.all(
      [...byOwner.entries()].map(([ownerId, ids]) => queryVectors(ownerId, questionEmbedding, queryTopK, ids)),
    );
    vectorMatches = perOwner.flat().sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, queryTopK);
  } else {
    vectorMatches = await queryVectors(userId, questionEmbedding, queryTopK, documentIds);
  }
  return vectorMatches;
}

export async function retrieveRelevantChunks(
  userId: string, 
  question: string, 
  topK = 5,
  documentIds?: string[]
): Promise<RetrievedChunk[]> {
  // 1 + 2. Semantic search. If embeddings or the vector store fail, fall
  // back to keyword search over the chunks saved in the database.
  let vectorMatches: Awaited<ReturnType<typeof queryVectors>> = [];
  try {
    vectorMatches = await semanticSearch(userId, question, topK, documentIds);
  } catch (err: any) {
    logger.warn('Semantic search unavailable; using keyword search only', { error: err?.message });
  }

  // 3. Keyword search over the passages saved in the database
  const keywordMatches = await keywordSearch(userId, question, documentIds);

  // 4. Merge. The two searches score on different scales, so rank each and
  // combine the ranks (reciprocal rank fusion): a passage found by both rises
  // to the top, and the best of either still makes the cut.
  const merged = new Map<string, RetrievedChunk>();
  const add = (chunk: Omit<RetrievedChunk, 'score' | 'documentName'>, rank: number) => {
    const key = `${chunk.documentId}:${chunk.text.slice(0, 80)}`;
    const existing = merged.get(key);
    const score = 1 / (RANK_FUSION_K + rank);
    if (existing) existing.score += score;
    else merged.set(key, { ...chunk, documentName: '...', score });
  };
  vectorMatches.forEach((match, rank) => {
    const metadata = match.metadata as VectorMetadata;
    add({ text: metadata.text, documentId: metadata.documentId, page: metadata.pageNumber }, rank);
  });
  keywordMatches.forEach((match, rank) => {
    add({ text: match.text, documentId: match.documentId, page: match.pageNumber || undefined }, rank);
  });
  const initialChunks = [...merged.values()].sort((x, y) => y.score - x.score);

  // Nothing matched (e.g. "summarise this" has no distinctive keywords, or
  // semantic search is unavailable): give the model passages spread through
  // the selected documents rather than no context at all.
  if (initialChunks.length === 0) {
    const pool = await prisma.chunk.findMany({
      where: documentIds?.length ? { documentId: { in: documentIds } } : { userId },
      orderBy: [{ documentId: 'asc' }, { startIndex: 'asc' }],
      take: 200,
      select: { text: true, documentId: true, pageNumber: true },
    });
    const want = Math.max(topK, 6);
    const step = Math.max(1, Math.floor(pool.length / want));
    pool.filter((_, i) => i % step === 0).slice(0, want).forEach((c) =>
      initialChunks.push({ text: c.text, documentId: c.documentId, documentName: '...', score: 0, page: c.pageNumber || undefined }),
    );
  }

  // 5. Fetch document names for titles
  const foundDocIds = Array.from(new Set(initialChunks.map(c => c.documentId)));
  const docs = await prisma.document.findMany({
    where: { id: { in: foundDocIds }, ...(documentIds?.length ? {} : { userId }) },
    select: { id: true, name: true }
  });
  const docMap = new Map(docs.map(d => [d.id, d.name]));

  // The search index can still hold passages of a deleted document (removing
  // them is best effort); they must not be quoted in answers.
  const knownChunks = initialChunks.filter(c => docMap.has(c.documentId));
  knownChunks.forEach(c => {
    c.documentName = docMap.get(c.documentId)!;
  });
  if (knownChunks.length === 0) return [];

  // 6. Diversification & Pruning (Essential for Multi-Doc Chat)
  let prunedChunks = knownChunks;
  if (documentIds && documentIds.length > 2) {
    // If many docs are selected, ensure we don't over-saturate with one doc
    const perDocLimit = documentIds.length > 5 ? 2 : 3;
    const docCounts: Record<string, number> = {};
    
    // Sort by score first to keep the best ones
    prunedChunks = knownChunks
      .sort((a, b) => b.score - a.score)
      .filter(chunk => {
        docCounts[chunk.documentId] = (docCounts[chunk.documentId] || 0) + 1;
        return docCounts[chunk.documentId] <= perDocLimit;
      });
  }

  // 7. Rerank results with Cohere (Essential for Hybrid Search)
  return await rerankChunks(question, prunedChunks, topK);
}
