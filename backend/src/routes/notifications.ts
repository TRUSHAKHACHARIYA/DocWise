import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { requireAuth } from '../middleware/auth';

export async function notificationRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  // Newest first, with the number of unread ones for the bell badge.
  app.get('/', async (req, reply) => {
    const userId = req.user!.id;
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }).parse(req.query);
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: limit }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return reply.send({ notifications, unreadCount });
  });

  // Mark some (ids) or all notifications as read.
  app.post('/read', async (req, reply) => {
    const userId = req.user!.id;
    const { ids } = z.object({ ids: z.array(z.string().uuid()).max(100).optional() }).parse(req.body ?? {});
    await prisma.notification.updateMany({
      where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() },
    });
    return reply.send({ ok: true });
  });
}
