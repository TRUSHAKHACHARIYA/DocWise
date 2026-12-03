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
import { incrementUsage } from '../services/usage';
import { ingestionQueue } from '../services/queue';
import { scrapeUrl } from '../services/scraper';
import { deleteVectorsByDocumentId } from '../services/vectorStore';
import { looksSuspiciousTextPayload, validateUploadMimeType, validateUploadSignature } from '../utils/uploadSecurity';

export async function documentRoutes(app: FastifyInstance) {
  app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10MB
    }
  });

  app.addHook('preHandler', requireVerified);
  
  app.post('/upload', { preHandler: [checkDocumentLimit] }, async (req, reply) => {
    const data = await req.file();
    if (!data) {
      return reply.code(400).send({ error: 'No file uploaded' });
    }

    const userId = req.user!.id;
    const buffer = await data.toBuffer();
    const sizeBytes = buffer.length;

    if (!validateUploadMimeType(data.mimetype)) {
      return reply.code(400).send({ error: "Unsupported file type" });
    }

    if (!validateUploadSignature(buffer, data.mimetype)) {
      return reply.code(400).send({ error: "File signature does not match declared MIME type" });
    }

    if (looksSuspiciousTextPayload(buffer, data.mimetype)) {
      return reply.code(400).send({ error: "Potentially unsafe text payload detected" });
    }

    try {
      // 1. Upload to S3/R2
      const { key } = await uploadFile(buffer, data.mimetype, data.filename, userId);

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
      await ingestionQueue.add('process-file', {
        documentId: document.id,
        userId,
        // The worker downloads the file from storage. Embedding the Buffer
        // here broke processing: BullMQ serialises job data as JSON, so the
        // worker received { type: 'Buffer', data: [...] } instead of bytes.
        s3Key: key,
        mimetype: data.mimetype,
        filename: data.filename
      });
      
      await incrementUsage(userId, 'docsUploaded');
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
      await ingestionQueue.add('process-url', {
        documentId: document.id,
        userId,
        text, // For URLs we already have the text
        mimetype: 'text/html',
        filename: title,
        isUrl: true
      });

      await incrementUsage(userId, 'docsUploaded');
      return reply.code(201).send({ document });
    } catch (error: any) {
      app.log.error(error);
      return reply.code(500).send({ error: 'URL ingestion failed' });
    }
  });

  app.get('/', async (req, reply) => {
    const userId = req.user!.id;
    const { folderId, unfiled } = z.object({
      folderId: z.string().uuid().optional(),
      unfiled: z.enum(['true', 'false']).optional(),
    }).parse(req.query);

    const documents = await prisma.document.findMany({
      where: {
        userId,
        ...(folderId ? { folderId } : {}),
        ...(unfiled === 'true' ? { folderId: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        folder: { select: { id: true, name: true } },
      },
    });

    return reply.send({ documents });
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

    if (folderId) {
      const folder = await prisma.folder.findFirst({ where: { id: folderId, userId } });
      if (!folder) {
        return reply.code(404).send({ error: 'Folder not found' });
      }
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
      // 1. Delete from S3/R2
      await deleteFile(document.s3Key);
      
      // 2. Delete vectors from Pinecone
      await deleteVectorsByDocumentId(userId, document.id);

      // 3. Delete from DB (cascade deletes chunks if added)
      await prisma.document.delete({ where: { id } });

      return reply.send({ message: 'Document deleted successfully' });
    } catch (error) {
      app.log.error(error);
      return reply.code(500).send({ error: 'Failed to delete document' });
    }
  });

  app.get('/:id/view', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };

    const document = await prisma.document.findFirst({
      where: { id, userId }
    });

    if (!document) {
      return reply.code(404).send({ error: 'Document not found' });
    }

    try {
      const url = await getFileUrl(document.s3Key);
      return reply.send({ url });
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
        await deleteFile(doc.s3Key);
        await deleteVectorsByDocumentId(userId, doc.id);
      }));

      const result = await prisma.document.deleteMany({
        where: { id: { in: ids }, userId }
      });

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
