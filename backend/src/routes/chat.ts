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

import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { requireVerified } from '../middleware/auth';
import { extractKeywords, retrieveRelevantChunks } from '../services/retriever';
import { buildPrompt, getStreamingLLMResponse } from '../services/llm';
import { checkQuestionLimit } from '../middleware/usageLimits';
import { incrementUsage } from '../services/usage';
import { ensureAccessibleDocuments, filterAccessibleDocuments, filterAccessibleMessages } from '../services/workspaceAccess';
import { compareDocuments } from '../services/compare';
import { createBriefing, BriefingInputError } from '../services/briefing';

/** How many earlier messages the model sees; whole long chats would not fit. */
const HISTORY_LIMIT = 20;

/** Stored chunks (RetrievedChunk[] as JSON) -> the citation shape the client uses. */
export function formatStoredSources(raw: unknown): { title: string; excerpt: string; page?: number; documentId?: string }[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list.map((c: any) => ({
    title: c.title ?? c.documentName ?? 'Document',
    excerpt: c.excerpt ?? c.text ?? '',
    page: c.page ?? undefined,
    documentId: c.documentId,
  }));
}

export async function chatRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireVerified);

  // Compare two or more documents
  app.post('/compare', { preHandler: [checkQuestionLimit] }, async (req, reply) => {
    const userId = req.user!.id;
    const { documentIds, focus } = z.object({
      documentIds: z.array(z.string().uuid()).min(2).max(5),
      focus: z.string().max(200).optional(),
    }).parse(req.body);

    const ownedIds = await ensureAccessibleDocuments(userId, documentIds);

    try {
      const result = await compareDocuments(userId, ownedIds, focus);
      await incrementUsage(userId, 'questionsUsed');
      return reply.send(result);
    } catch (error: any) {
      return reply.code(400).send({ error: error.message || 'Comparison failed' });
    }
  });

  // Cited briefing across 1-5 documents.
  app.post('/briefing', { preHandler: [checkQuestionLimit] }, async (req, reply) => {
    const userId = req.user!.id;
    const { documentIds, topic } = z.object({
      documentIds: z.array(z.string().uuid()).min(1).max(5),
      topic: z.string().trim().max(200).optional(),
    }).parse(req.body);
    const ownedIds = await ensureAccessibleDocuments(userId, documentIds);
    try {
      const briefing = await createBriefing(userId, ownedIds, topic || undefined);
      await incrementUsage(userId, 'questionsUsed');
      return reply.send({ briefing });
    } catch (error: any) {
      app.log.error(error);
      if (error instanceof BriefingInputError) return reply.code(400).send({ error: error.message });
      return reply.code(502).send({ error: 'Could not create the briefing. Please try again.' });
    }
  });

  // Get all chat sessions
  app.get('/', async (req, reply) => {
    const userId = req.user!.id;
    const sessions = await prisma.chatSession.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      include: {
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1, // latest message
        }
      }
    });
    // Never surface a latest message derived from documents the user can no longer read.
    for (const s of sessions) {
      if (s.messages.length === 0) continue;
      if ((await filterAccessibleMessages(userId, s.messages)).length === s.messages.length) continue;
      const all = await prisma.message.findMany({ where: { sessionId: s.id }, orderBy: { createdAt: 'asc' } });
      const visible = await filterAccessibleMessages(userId, all);
      s.messages = visible.slice(-1);
    }
    return reply.send({ sessions });
  });

  // Create new session
  app.post('/', async (req, reply) => {
    const userId = req.user!.id;
    const { documentIds, title } = z.object({
      documentIds: z.array(z.string()).optional(),
      title: z.string().optional()
    }).parse(req.body);

    const ownedDocumentIds = await ensureAccessibleDocuments(userId, documentIds ?? []);

    const session = await prisma.chatSession.create({
      data: {
        userId,
        title: title || 'New Chat',
      }
    });

    if (ownedDocumentIds.length > 0) {
      await prisma.chatSessionDoc.createMany({
        data: ownedDocumentIds.map(docId => ({
          sessionId: session.id,
          documentId: docId
        })),
      });
    }

    return reply.send({ session });
  });

  // Get single session with messages
  app.get('/:sessionId', async (req, reply) => {
    const userId = req.user!.id;
    const { sessionId } = req.params as { sessionId: string };

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' }
        },
        documents: {
          include: { document: true }
        }
      }
    });

    if (!session) return reply.code(404).send({ error: 'Session not found' });
    // Messages store their retrieved chunks as JSON; return them in the same
    // shape the live stream sends, so citations survive a reload.
    const visibleMessages = await filterAccessibleMessages(userId, session.messages);
    const visibleDocIds = new Set(await filterAccessibleDocuments(userId, session.documents.map((d) => d.documentId)));
    const documents = session.documents.filter((d) => visibleDocIds.has(d.documentId));
    const messages = visibleMessages.map((m) => ({ ...m, sources: formatStoredSources(m.sources) }));
    return reply.send({ session: { ...session, documents, messages } });
  });

  // Update session documents
  app.patch('/:sessionId/documents', async (req, reply) => {
    const userId = req.user!.id;
    const { sessionId } = req.params as { sessionId: string };
    const { documentIds } = z.object({
      documentIds: z.array(z.string())
    }).parse(req.body);

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId }
    });

    if (!session) return reply.code(404).send({ error: 'Session not found' });

    const ownedDocumentIds = await ensureAccessibleDocuments(userId, documentIds);

    // Replace documents for the session
    await prisma.chatSessionDoc.deleteMany({
      where: { sessionId }
    });

    if (ownedDocumentIds.length > 0) {
      await prisma.chatSessionDoc.createMany({
        data: ownedDocumentIds.map(docId => ({
          sessionId,
          documentId: docId
        })),
      });
    }

    return reply.send({ success: true, documentIds: ownedDocumentIds });
  });

  // Send message and stream response (SSE)
  app.post('/:sessionId/message', { preHandler: [checkQuestionLimit] }, async (req, reply) => {
    const userId = req.user!.id;
    const { sessionId } = req.params as { sessionId: string };
    // Stored as typed and only ever shown as text. (Running it through an
    // HTML sanitiser turned "a < b" into "a &lt; b".)
    const { content } = z.object({ 
      content: z.string().trim().min(1).max(4000) 
    }).parse(req.body);

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId },
      include: {
        documents: true,
        messages: {
          orderBy: { createdAt: 'asc' }
        }
      }
    });

    if (!session) return reply.code(404).send({ error: 'Session not found' });

    // Bump the chat to the top of the list, then save the user's message.
    await prisma.chatSession.update({ where: { id: sessionId }, data: { updatedAt: new Date() } });
    await prisma.message.create({
      data: {
        sessionId,
        role: 'USER',
        content,
      }
    });

    // Determine document constraints
    // Re-check access on every question: someone removed from a workspace
    // must not keep reading its documents through an existing chat.
    const sessionDocIds = session.documents.map(d => d.documentId);
    const documentIds = await filterAccessibleDocuments(userId, sessionDocIds);
    if (sessionDocIds.length > 0 && documentIds.length === 0) {
      return reply.code(403).send({ error: 'You no longer have access to the documents in this chat.' });
    }

    // Retrieve chunks. A short follow-up ("and when does it end?") says too
    // little to search with, so search with the previous question as well.
    const previousQuestion = session.messages.filter((m) => m.role === 'USER').at(-1)?.content;
    const searchText = previousQuestion && extractKeywords(content).length < 3
      ? `${content} ${previousQuestion}`
      : content;
    const chunks = await retrieveRelevantChunks(
      userId,
      searchText,
      5,
      documentIds.length > 0 ? documentIds : undefined
    );

    // Setup history for Claude (only actual history, not this new message)
    const history = (await filterAccessibleMessages(userId, session.messages))
      .filter(msg => msg.content.trim())
      .slice(-HISTORY_LIMIT)
      .map(msg => ({
        role: msg.role === 'USER' ? 'user' : 'assistant',
        content: msg.content
      }));
    // The conversation sent to the model has to start with the user.
    while (history[0]?.role === 'assistant') history.shift();

    // Build prompt
    const systemPrompt = session.sourceOnly
      ? 'You are DocWise, a document-grounded assistant. You must only answer from the provided context passages. Never invent facts.'
      : 'You are DocWise, an intelligent assistant. Only use the provided context to answer questions.';
    const { messages } = await buildPrompt(systemPrompt, history, content, chunks, session.sourceOnly);

    // Set up SSE headers. Writing to reply.raw bypasses Fastify's reply, so
    // copy the headers plugins already set (CORS, security) or the browser
    // blocks the stream when the frontend is on another site.
    reply.hijack();
    for (const [name, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) reply.raw.setHeader(name, value as any);
    }
    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache');
    reply.raw.setHeader('Connection', 'keep-alive');
    
    // Send sources first as metadata
    const formattedSources = chunks.map(chunk => ({
      title: chunk.documentName,
      excerpt: chunk.text,
      page: chunk.page,
      documentId: chunk.documentId
    }));
    reply.raw.write(`data: ${JSON.stringify({ sources: formattedSources })}\n\n`);

    try {
      // Use the service to handle streaming and get the full response
      const fullAssistantContent = await getStreamingLLMResponse(systemPrompt, messages, reply);

      if (!fullAssistantContent.trim()) throw new Error('The model returned an empty answer');

      // Save assistant response to DB
      const saved = await prisma.message.create({
        data: {
          sessionId,
          role: 'ASSISTANT',
          content: fullAssistantContent,
          sources: JSON.stringify(chunks)
        }
      });

      // Increment question usage
      await incrementUsage(userId, 'questionsUsed');
 
      if (!reply.raw.writableEnded) {
        // The saved id lets the page rate this answer without reloading.
        reply.raw.write(`data: ${JSON.stringify({ messageId: saved.id })}\n\n`);
        reply.raw.write('data: [DONE]\n\n');
        reply.raw.end();
      }
    } catch (err) {
      app.log.error(err);
      if (!reply.raw.writableEnded) {
        reply.raw.write(`data: ${JSON.stringify({ error: 'Failed to generate response' })}\n\n`);
        reply.raw.end();
      }
    }
  });

  // NEW: Message Feedback (Thumbs Up/Down)
  app.post('/:sessionId/messages/:messageId/feedback', async (req, reply) => {
    const userId = req.user!.id;
    const { sessionId, messageId } = req.params as { sessionId: string; messageId: string };
    const { isPositive, comment } = z.object({
      isPositive: z.boolean(),
      comment: z.string().optional()
    }).parse(req.body);

    const message = await prisma.message.findFirst({
      where: { 
        id: messageId, 
        sessionId,
        session: { userId } 
      }
    });

    if (!message) {
      return reply.code(404).send({ error: 'Message not found' });
    }

    const feedback = await prisma.messageFeedback.upsert({
      where: { messageId },
      update: { isPositive, comment },
      create: {
        messageId,
        isPositive,
        comment
      }
    });

    return reply.send({ success: true, feedback });
  });

  // Update session (title and/or source-only mode)
  app.patch('/:sessionId', async (req, reply) => {
    const userId = req.user!.id;
    const { sessionId } = req.params as { sessionId: string };
    const body = z.object({
      title: z.string().min(1).max(100).trim().optional(),
      sourceOnly: z.boolean().optional(),
    }).parse(req.body);

    if (body.title === undefined && body.sourceOnly === undefined) {
      return reply.code(400).send({ error: 'No updates provided' });
    }

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId }
    });

    if (!session) return reply.code(404).send({ error: 'Session not found' });

    const updatedSession = await prisma.chatSession.update({
      where: { id: sessionId },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.sourceOnly !== undefined ? { sourceOnly: body.sourceOnly } : {}),
      }
    });

    return reply.send({ session: updatedSession });
  });

  // Delete session
  app.delete('/:sessionId', async (req, reply) => {
    const userId = req.user!.id;
    const { sessionId } = req.params as { sessionId: string };

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId }
    });

    if (!session) return reply.code(404).send({ error: 'Session not found' });

    await prisma.chatSession.delete({
      where: { id: sessionId }
    });

    return reply.send({ success: true });
  });
}
