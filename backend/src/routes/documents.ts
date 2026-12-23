import { randomUUID } from 'crypto';
import { FastifyInstance } from 'fastify';
import { Plan, Role } from "@prisma/client";

declare module 'fastify' {
  interface FastifyRequest {
    user?: {
      id: string;
      role: Role;
      plan: Plan;
      trialEndsAt?: Date | null;
    };
  }
}

import multipart from '@fastify/multipart';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { uploadFile, getFileUrl, deleteFile } from '../services/fileStorage';
import { requireVerified } from '../middleware/auth';
import { checkDocumentLimit } from '../middleware/usageLimits';
import { incrementUsage, storageLimitError } from '../services/usage';
import { logAudit } from '../services/audit';
import { ingestionQueue } from '../services/queue';
import { ScrapeError, scrapeUrl } from '../services/scraper';
import { deleteVectorsByDocumentId } from '../services/vectorStore';
import { looksSuspiciousTextPayload, validateUploadMimeType, validateUploadSignature } from '../utils/uploadSecurity';
import { checkQuestionLimit } from '../middleware/usageLimits';
import { summarizeDocument, BriefingInputError } from '../services/briefing';
import { accessibleDocumentWhere, canWriteFolder } from '../services/workspaceAccess';
import { Prisma } from '@prisma/client';

const QUEUE_DOWN = 'Document processing is temporarily unavailable. Please try again in a few minutes.';

export async function documentRoutes(app: FastifyInstance) {
  app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10MB
    }
  });

  app.addHook('preHandler', requireVerified);

  /** Queue a new document; if that fails, remove it rather than leave it "processing" for ever. */
  async function enqueue(documentId: string, ...job: Parameters<typeof ingestionQueue.add>): Promise<boolean> {
    try {
      await ingestionQueue.add(...job);
      return true;
    } catch (err) {
      app.log.error({ err }, 'Could not queue document for processing');
      await prisma.document.deleteMany({ where: { id: documentId } });
      return false;
    }
  }
  
  app.post('/upload', { preHandler: [checkDocumentLimit] }, async (req, reply) => {
    const data = await req.file();
    if (!data) {
      return reply.code(400).send({ error: 'No file uploaded' });
    }

    const userId = req.user!.id;
    const buffer = await data.toBuffer();
    const sizeBytes = buffer.length;

    if (sizeBytes === 0) {
      return reply.code(400).send({ error: 'That file is empty' });
    }

    if (!validateUploadMimeType(data.mimetype)) {
      return reply.code(400).send({ error: "Unsupported file type" });
    }

    if (!validateUploadSignature(buffer, data.mimetype)) {
      return reply.code(400).send({ error: "File signature does not match declared MIME type" });
    }

    if (looksSuspiciousTextPayload(buffer, data.mimetype)) {
      return reply.code(400).send({ error: "Potentially unsafe text payload detected" });
    }

    const overLimit = await storageLimitError(req.user!, sizeBytes);
    if (overLimit) return reply.code(403).send({ error: overLimit });

    try {
      // 1. Upload to S3/R2. If storage is unavailable, still process the
      // document from the uploaded bytes so it can be searched and asked
      // about; only "open original file" won't be possible.
      let key: string;
      let stored = true;
      try {
        ({ key } = await uploadFile(buffer, data.mimetype, data.filename, userId));
      } catch (storageError) {
        stored = false;
        key = `unstored/${userId}/${randomUUID()}`;
        app.log.error({ err: storageError }, 'File storage failed; processing without a stored original');
      }

      // 2. Create database record
      const document = await prisma.document.create({
        data: {
          userId,
          name: data.filename,
          s3Key: key,
          sizeBytes,
          mimeType: data.mimetype,
          status: 'PROCESSING',
        }
      });

      // Run pipeline in background via BullMQ
      const queued = await enqueue(document.id, 'process-file', {
        documentId: document.id,
        userId,
        // The worker downloads the file from storage. Embedding the Buffer
        // here broke processing: BullMQ serialises job data as JSON, so the
        // worker received { type: 'Buffer', data: [...] } instead of bytes.
        // Without storage, the bytes travel in the job as compact base64.
        ...(stored ? { s3Key: key } : { fileBase64: buffer.toString('base64') }),
        mimetype: data.mimetype,
        filename: data.filename
      });
      if (!queued) {
        if (stored) await deleteFile(key).catch((err) => app.log.warn({ err }, 'File cleanup failed'));
        return reply.code(503).send({ error: QUEUE_DOWN });
      }

      await incrementUsage(userId, 'docsUploaded');
      await logAudit(userId, 'DOCUMENT_UPLOADED', 'Document', document.id, { name: document.name }, req.ip, req.headers['user-agent']);
      return reply.code(201).send({ document });
    } catch (error: any) {
      app.log.error(error);
      return reply.code(500).send({ error: 'File upload failed' });
    }
  });

  app.post('/ingest-url', { preHandler: [checkDocumentLimit] }, async (req, reply) => {
    const { url } = z.object({ url: z.string().url() }).parse(req.body);
    const userId = req.user!.id;

    try {
      // 1. Scrape content
      const { title, text } = await scrapeUrl(url);

      const overLimit = await storageLimitError(req.user!, Buffer.byteLength(text));
      if (overLimit) return reply.code(403).send({ error: overLimit });

      // 2. Create database record
      const document = await prisma.document.create({
        data: {
          userId,
          name: title,
          s3Key: `web/${userId}/${Date.now()}-${title.substring(0, 20)}.txt`,
          sizeBytes: Buffer.byteLength(text),
          mimeType: 'text/html',
          status: 'PROCESSING',
        }
      });

      // Run pipeline in background via BullMQ
      const queued = await enqueue(document.id, 'process-url', {
        documentId: document.id,
        userId,
        text, // For URLs we already have the text
        mimetype: 'text/html',
        filename: title,
        isUrl: true
      });
      if (!queued) return reply.code(503).send({ error: QUEUE_DOWN });

      await incrementUsage(userId, 'docsUploaded');
      await logAudit(userId, 'DOCUMENT_UPLOADED', 'Document', document.id, { name: document.name }, req.ip, req.headers['user-agent']);
      return reply.code(201).send({ document });
    } catch (error: any) {
      if (error instanceof ScrapeError) return reply.code(400).send({ error: error.message });
      app.log.error(error);
      return reply.code(500).send({ error: 'URL ingestion failed' });
    }
  });

  app.get('/', async (req, reply) => {
    const userId = req.user!.id;
    const { folderId, unfiled, workspaceId, scope } = z.object({
      folderId: z.string().uuid().optional(),
      unfiled: z.enum(['true', 'false']).optional(),
      workspaceId: z.string().uuid().optional(),
      // "all" (default): own documents plus those shared through workspaces.
      scope: z.enum(['all', 'own', 'shared']).optional().default('all'),
    }).parse(req.query);

    const access: Prisma.DocumentWhereInput =
      scope === 'own' ? { userId }
      : scope === 'shared' ? { AND: [accessibleDocumentWhere(userId), { NOT: { userId } }] }
      : accessibleDocumentWhere(userId);

    const documents = await prisma.document.findMany({
      where: {
        AND: [
          access,
          folderId ? { folderId } : {},
          unfiled === 'true' ? { folderId: null, userId } : {},
          workspaceId ? { folder: { workspaceId } } : {},
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        folder: { select: { id: true, name: true, workspace: { select: { id: true, name: true } } } },
        user: { select: { name: true } },
      },
    });

    return reply.send({
      documents: documents.map(({ user, ...d }) => ({ ...d, isOwner: d.userId === userId, ownerName: user.name, summary: undefined })),
    });
  });

  app.patch('/:id/folder', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const { folderId } = z.object({
      folderId: z.string().uuid().nullable(),
    }).parse(req.body);

    const document = await prisma.document.findFirst({ where: { id, userId } });
    if (!document) {
      return reply.code(404).send({ error: 'Document not found' });
    }

    if (folderId && !(await canWriteFolder(userId, folderId))) {
      return reply.code(404).send({ error: 'Folder not found' });
    }

    const updated = await prisma.document.update({
      where: { id },
      data: { folderId },
      include: { folder: { select: { id: true, name: true } } },
    });

    return reply.send({ document: updated });
  });

  app.delete('/:id', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };

    const document = await prisma.document.findFirst({
      where: { id, userId }
    });

    if (!document) {
      return reply.code(404).send({ error: 'Document not found' });
    }

    try {
      // 1. Delete from S3/R2 (best effort: a storage outage must not block deletion)
      if (document.s3Key.startsWith('users/')) {
        await deleteFile(document.s3Key).catch((err) => app.log.warn({ err }, 'File cleanup failed'));
      }
      
      // 2. Delete vectors from Pinecone (best effort, like the file above)
      await deleteVectorsByDocumentId(userId, document.id).catch((err) => app.log.warn({ err }, 'Vector cleanup failed'));

      // 3. Delete from DB (cascade deletes chunks if added)
      await prisma.document.delete({ where: { id } });
      await logAudit(userId, 'DOCUMENT_DELETED', 'Document', id, { name: document.name }, req.ip, req.headers['user-agent']);

      return reply.send({ message: 'Document deleted successfully' });
    } catch (error) {
      app.log.error(error);
      return reply.code(500).send({ error: 'Failed to delete document' });
    }
  });

  // Full details for the document panel.
  app.get('/:id', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const document = await prisma.document.findFirst({
      where: { AND: [{ id }, accessibleDocumentWhere(userId)] },
      include: {
        folder: { select: { id: true, name: true, workspace: { select: { id: true, name: true } } } },
        user: { select: { name: true } },
        _count: { select: { chatSessions: true } },
      },
    });
    if (!document) {
      return reply.code(404).send({ error: 'Document not found' });
    }
    return reply.send({ document });
  });

  // Run processing again for an uploaded file (e.g. after a failure caused
  // by a since-fixed configuration problem). Web pages aren't stored, so
  // they are re-added from their URL instead.
  app.post('/:id/reprocess', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const document = await prisma.document.findFirst({ where: { id, userId } });
    if (!document) {
      return reply.code(404).send({ error: 'Document not found' });
    }
    if (!document.s3Key.startsWith('users/')) {
      return reply.code(400).send({ error: 'Only uploaded files can be re-processed. Add the web page again instead.' });
    }
    if (document.status === 'PROCESSING') {
      return reply.code(409).send({ error: 'This document is already being processed.' });
    }

    try {
      await deleteVectorsByDocumentId(userId, document.id).catch((err) => app.log.warn({ err }, 'Vector cleanup failed'));
      await prisma.chunk.deleteMany({ where: { documentId: document.id } });
      const updated = await prisma.document.update({
        where: { id: document.id },
        data: { status: 'PROCESSING', progress: 0, detailedStatus: 'Queued for re-processing', errorReason: null, chunkCount: 0, summary: Prisma.DbNull },
      });
      try {
        await ingestionQueue.add('process-file', {
          documentId: document.id,
          userId,
          s3Key: document.s3Key,
          mimetype: document.mimeType,
          filename: document.name,
        });
      } catch (err) {
        app.log.error({ err }, 'Could not queue document for re-processing');
        await prisma.document.update({ where: { id: document.id }, data: { status: 'FAILED', detailedStatus: null, errorReason: QUEUE_DOWN } });
        return reply.code(503).send({ error: QUEUE_DOWN });
      }
      return reply.send({ document: updated });
    } catch (error) {
      app.log.error(error);
      return reply.code(500).send({ error: 'Could not start re-processing' });
    }
  });

  // Cached summary, if one was generated.
  app.get('/:id/summary', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const document = await prisma.document.findFirst({ where: { AND: [{ id }, accessibleDocumentWhere(req.user!.id)] }, select: { summary: true } });
    if (!document) return reply.code(404).send({ error: 'Document not found' });
    return reply.send({ summary: document.summary ?? null });
  });

  // Generate (or return the cached) cited summary. Generating counts as one
  // question; returning a cached summary is free.
  app.post('/:id/summary', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { refresh } = z.object({ refresh: z.boolean().optional() }).parse(req.body ?? {});
    const document = await prisma.document.findFirst({ where: { AND: [{ id }, accessibleDocumentWhere(userId)] }, select: { status: true, summary: true } });
    if (!document) return reply.code(404).send({ error: 'Document not found' });
    if (document.summary && !refresh) return reply.send({ summary: document.summary, cached: true });
    if (document.status !== 'READY') return reply.code(409).send({ error: 'The document is not ready yet.' });

    await checkQuestionLimit(req, reply);
    if (reply.sent) return;

    try {
      const summary = await summarizeDocument(userId, id);
      await prisma.document.update({ where: { id }, data: { summary: summary as unknown as Prisma.InputJsonValue } });
      await incrementUsage(userId, 'questionsUsed');
      return reply.send({ summary, cached: false });
    } catch (error: any) {
      app.log.error(error);
      if (error instanceof BriefingInputError) return reply.code(400).send({ error: error.message });
      return reply.code(502).send({ error: 'Could not generate a summary. Please try again.' });
    }
  });

  app.get('/:id/view', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };

    const document = await prisma.document.findFirst({
      where: { AND: [{ id }, accessibleDocumentWhere(userId)] }
    });

    if (!document) {
      return reply.code(404).send({ error: 'Document not found' });
    }
    if (document.s3Key.startsWith('web/')) {
      return reply.code(404).send({ error: 'This was imported from a web page, so there is no file to open. You can still ask questions about it.' });
    }
    if (document.s3Key.startsWith('unstored/')) {
      return reply.code(404).send({ error: 'The original file was not stored, so it cannot be opened. You can still ask questions about it.' });
    }

    try {
      const url = await getFileUrl(document.s3Key);
      return reply.send({ url, mimeType: document.mimeType });
    } catch (error) {
      app.log.error(error);
      return reply.code(500).send({ error: 'Failed to generate viewing URL' });
    }
  });

  // NEW: Bulk delete docs
  app.post('/bulk-delete', async (req, reply) => {
    const userId = req.user!.id;
    const { ids } = z.object({
      ids: z.array(z.string()).min(1)
    }).parse(req.body);

    try {
      const documents = await prisma.document.findMany({
        where: { id: { in: ids }, userId }
      });

      // Cleanup files and vectors in parallel
      await Promise.all(documents.map(async (doc) => {
        if (doc.s3Key.startsWith('users/')) await deleteFile(doc.s3Key).catch((err) => app.log.warn({ err }, 'File cleanup failed'));
        await deleteVectorsByDocumentId(userId, doc.id).catch((err) => app.log.warn({ err }, 'Vector cleanup failed'));
      }));

      const result = await prisma.document.deleteMany({
        where: { id: { in: ids }, userId }
      });

      await logAudit(userId, 'DOCUMENTS_DELETED', 'Document', undefined, { names: documents.map((d) => d.name) }, req.ip, req.headers['user-agent']);

      return reply.send({ 
        message: `${result.count} documents deleted successfully`,
        count: result.count
      });
    } catch (error) {
      app.log.error(error);
      return reply.code(500).send({ error: 'Failed to perform bulk deletion' });
    }
  });
}
