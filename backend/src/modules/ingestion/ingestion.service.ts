import { notifyDocumentStatus } from '../../services/notifications';
import { prisma } from '../../utils/prisma';
import { chunkText } from '../chunking/chunker.factory';
import { embedChunks } from '../embeddings';
import { upsertVectors, deleteVectorsByDocumentId } from '../../services/vectorStore';
import { logger } from '../../utils/logger';
import { DocumentStructure } from './parsers/parser.types';

export interface IngestionExtras {
  structure?: DocumentStructure;
  structuralMetadata?: Record<string, unknown>;
}

const NO_TEXT_REASON = 'No readable text was found in this document.';

export async function processTextIngestion(
  userId: string,
  documentId: string,
  text: string,
  pageCount: number = 0,
  pages?: string[],
  extras?: IngestionExtras
) {
  try {
    logger.info(`Starting ingestion for document ${documentId}`, { userId, pageCount });

    // A retry (BullMQ backoff or a manual dead-letter retry) re-runs this whole
    // pipeline from scratch. Clear out any chunks/vectors a previous attempt
    // already wrote so retries don't produce duplicate chunk rows or leave
    // stale vectors behind when the new run produces fewer chunks.
    await prisma.chunk.deleteMany({ where: { documentId } });
    // Best effort: the vector store being unavailable must not stop the text
    // from being saved (keyword search still works from the database).
    try {
      await deleteVectorsByDocumentId(userId, documentId);
    } catch (err: any) {
      logger.warn(`Could not clear old vectors for ${documentId}`, { error: err?.message });
    }

    await prisma.document.update({
      where: { id: documentId },
      data: { detailedStatus: 'Chunking text...', progress: 10 }
    });

    let allChunks: { text: string, startIndex: number, pageNumber?: number }[] = [];

    if (pages && pages.length > 0) {
      pages.forEach((pageText, index) => {
        const pageNumber = index + 1;
        const pageChunks = chunkText(pageText);
        allChunks.push(...pageChunks.map(c => ({ ...c, pageNumber })));
      });
    } else if (extras?.structure && extras.structure.sections.length > 1) {
      // Structure-aware chunking: chunk each detected section separately
      // so chunks never straddle section boundaries.
      for (const section of extras.structure.sections) {
        const sectionBody = section.title ? `${section.title}\n\n${section.content}` : section.content;
        const sectionChunks = chunkText(sectionBody);
        allChunks.push(...sectionChunks.map(c => ({
          ...c,
          startIndex: section.startIndex + c.startIndex,
        })));
      }
    } else {
      allChunks = chunkText(text);
    }

    logger.info(`Document ${documentId} fragmented into ${allChunks.length} chunks`);

    if (allChunks.length > 0) {
      await prisma.document.update({
        where: { id: documentId },
        data: { detailedStatus: 'Generating embeddings...', progress: 40 }
      });

      // Semantic search needs embeddings + the vector store. If either is
      // misconfigured or down, keep going: chunks are still saved and the
      // retriever falls back to keyword search over them.
      let semanticIndexed = true;
      try {
        const chunkTexts = allChunks.map(c => c.text);
        logger.info(`Generating embeddings for ${allChunks.length} chunks...`);
        const embeddings = await embedChunks(chunkTexts);

        const vectors = allChunks.map((chunk, idx) => ({
          id: `${documentId}_chunk_${idx}`,
          values: embeddings[idx],
          metadata: {
            documentId,
            userId,
            text: chunk.text,
            startIndex: chunk.startIndex,
            pageNumber: chunk.pageNumber
          }
        }));

        await upsertVectors(userId, vectors);
      } catch (err: any) {
        semanticIndexed = false;
        logger.warn(`Semantic indexing failed for ${documentId}; using keyword search only`, { error: err?.message });
      }

      await prisma.document.update({
        where: { id: documentId },
        data: { detailedStatus: 'Saving to database...', progress: 80 }
      });

      const dbChunks = allChunks.map((chunk) => ({
        documentId,
        userId,
        text: chunk.text,
        startIndex: chunk.startIndex,
        pageNumber: chunk.pageNumber ?? null
      }));

      await prisma.chunk.createMany({ data: dbChunks });

      await prisma.document.update({
        where: { id: documentId },
        data: {
          status: 'READY',
          detailedStatus: semanticIndexed ? 'Complete' : 'Complete (keyword search only)',
          progress: 100,
          chunkCount: allChunks.length,
          pageCount,
          errorReason: null
        }
      });
      logger.info(`Ingestion complete for document ${documentId}`);
    } else {
      await prisma.document.update({
        where: { id: documentId },
        data: { status: 'FAILED', chunkCount: 0, pageCount, detailedStatus: null, errorReason: NO_TEXT_REASON }
      });
      // Not thrown: trying again would give the same result.
      await notifyDocumentStatus(documentId, 'FAILED', NO_TEXT_REASON);
      return;
    }
    await notifyDocumentStatus(documentId, 'READY');
  } catch (error: any) {
    // The queue decides whether this was the final attempt (FAILED) or a
    // retry is coming (stays PROCESSING); see processIngestionData.
    logger.error(`Ingestion failed for document ${documentId}`, { error: error.message });
    throw error;
  }
}
