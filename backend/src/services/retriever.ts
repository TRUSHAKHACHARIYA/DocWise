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
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));

  return Array.from(new Set(words)).slice(0, max);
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

  // 3. Query Database (Keyword Search)
  const keywords = extractKeywords(question);
  const keywordCandidates = keywords.length > 0
    ? await prisma.chunk.findMany({
        where: {
          // Explicit (access-checked) documents may belong to other users.
          ...(documentIds?.length ? { documentId: { in: documentIds } } : { userId }),
          OR: keywords.map((keyword) => ({ text: { contains: keyword, mode: 'insensitive' as const } })),
        },
        take: 30,
        select: { id: true, text: true, documentId: true, startIndex: true, pageNumber: true }
      })
    : [];

  // findMany's OR only tells us a chunk matched at least one keyword, not how
  // relevant it is — rank by how many distinct keywords it actually contains
  // and keep the strongest matches.
  const keywordMatches = keywordCandidates
    .map((candidate) => {
      const lowerText = candidate.text.toLowerCase();
      const matchCount = keywords.filter((keyword) => lowerText.includes(keyword)).length;
      return { ...candidate, matchCount };
    })
    .sort((a, b) => b.matchCount - a.matchCount)
    .slice(0, 10);

  // 4. Merge results and deduplicate
  // We prioritize vector search but include keyword matches if they are unique
  const initialChunks: RetrievedChunk[] = vectorMatches.map((match) => {
    const metadata = match.metadata as VectorMetadata;
    return {
      text: metadata.text,
      documentId: metadata.documentId,
      documentName: '...', // Placeholder until we fetch names
      score: match.score || 0,
      page: metadata.pageNumber,
    };
  });

  // Add keyword matches that aren't already represented in vector results
  keywordMatches.forEach(km => {
    const exists = initialChunks.some(c => c.documentId === km.documentId && c.text.includes(km.text.substring(0, 50)));
    if (!exists) {
      initialChunks.push({
        text: km.text,
        documentId: km.documentId,
        documentName: '...',
        // Base score for keyword matches before reranking, nudged up by how
        // many distinct keywords matched so the pre-rerank pruning step
        // (below) doesn't discard the strongest keyword hits first.
        score: Math.min(0.5 + km.matchCount * 0.05, 0.9),
        page: km.pageNumber || undefined,
      });
    }
  });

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
      initialChunks.push({ text: c.text, documentId: c.documentId, documentName: '...', score: 0.3, page: c.pageNumber || undefined }),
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
