import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { requireAdmin } from '../middleware/auth';
import { Prisma } from '@prisma/client';
import { logAudit } from '../services/audit';
import { cancelActiveSubscription } from '../services/billing';
import { purgeUserFiles } from '../services/userCleanup';
import { getSettings, updateSettings } from '../services/systemSettings';

export async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAdmin);

  // Get overall stats
  app.get('/stats', async (req, reply) => {
    const userCount = await prisma.user.count();
    const docCount = await prisma.document.count();
    const chatCount = await prisma.chatSession.count();
    const messageCount = await prisma.message.count();

    // Get recently active users (last 7 days)
    const activeUsers = await prisma.user.count({
        where: { createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } }
    });

    // Get plan distribution
    const planDistribution = await prisma.user.groupBy({
        by: ['plan'],
        _count: { plan: true }
    });

    return reply.send({
      userCount,
      docCount,
      chatCount,
      messageCount,
      activeUsers,
      planDistribution: planDistribution.map(p => ({
          plan: p.plan,
          count: p._count.plan
      }))
    });
  });

  // List users with search, filters and pagination
  app.get('/users', async (req, reply) => {
    const query = z.object({
      search: z.string().trim().optional(),
      role: z.enum(['USER', 'ADMIN']).optional(),
      plan: z.enum(['FREE', 'STARTER', 'PRO', 'ENTERPRISE']).optional(),
      verified: z.enum(['true', 'false']).optional(),
      sort: z.enum(['newest', 'oldest', 'name', 'email']).optional().default('newest'),
      page: z.coerce.number().int().min(1).optional().default(1),
      limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    }).parse(req.query);

    const where: Prisma.UserWhereInput = {
      ...(query.search ? { OR: [
        { email: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ] } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(query.plan ? { plan: query.plan } : {}),
      ...(query.verified ? { verifiedAt: query.verified === 'true' ? { not: null } : null } : {}),
    };
    const orderBy: Prisma.UserOrderByWithRelationInput =
      query.sort === 'oldest' ? { createdAt: 'asc' }
      : query.sort === 'name' ? { name: 'asc' }
      : query.sort === 'email' ? { email: 'asc' }
      : { createdAt: 'desc' };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: { _count: { select: { documents: true, chatSessions: true } } },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy,
      }),
      prisma.user.count({ where }),
    ]);

    return reply.send({
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        plan: u.plan,
        verifiedAt: u.verifiedAt,
        createdAt: u.createdAt,
        docCount: u._count.documents,
        chatCount: u._count.chatSessions,
      })),
      total,
      pages: Math.ceil(total / query.limit),
    });
  });

  // Change a user's plan or role, or mark their email verified.
  app.patch('/users/:id', async (req, reply) => {
    const adminId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const body = z.object({
      role: z.enum(['USER', 'ADMIN']).optional(),
      plan: z.enum(['FREE', 'STARTER', 'PRO', 'ENTERPRISE']).optional(),
      verified: z.literal(true).optional(),
    }).parse(req.body);

    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, verifiedAt: true } });
    if (!target) return reply.code(404).send({ error: 'User not found' });

    if (body.role === 'USER' && target.role === 'ADMIN') {
      if (id === adminId) return reply.code(400).send({ error: 'You cannot remove your own admin role.' });
      if ((await prisma.user.count({ where: { role: 'ADMIN' } })) <= 1) {
        return reply.code(400).send({ error: 'At least one admin must remain.' });
      }
    }

    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(body.role ? { role: body.role } : {}),
        ...(body.plan ? { plan: body.plan } : {}),
        ...(body.verified && !target.verifiedAt ? { verifiedAt: new Date(), verificationToken: null, verificationExpires: null } : {}),
      },
      select: { id: true, email: true, name: true, role: true, plan: true, verifiedAt: true, createdAt: true },
    });
    await logAudit(adminId, 'ADMIN_USER_UPDATED', 'User', id, body, req.ip, req.headers['user-agent']);
    return reply.send({ user });
  });

  // Delete a user with their files and search-index entries.
  app.delete('/users/:id', async (req, reply) => {
    const adminId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    if (id === adminId) return reply.code(400).send({ error: 'Delete your own account from Settings instead.' });
    const target = await prisma.user.findUnique({ where: { id }, select: { email: true } });
    if (!target) return reply.code(404).send({ error: 'User not found' });

    try {
      await cancelActiveSubscription(id);
    } catch (error: any) {
      app.log.error({ err: error?.response?.data || error }, 'Could not cancel subscription before deleting user');
      return reply.code(502).send({ error: "Could not cancel this user's subscription, so they were not deleted. Please try again." });
    }
    await purgeUserFiles(id);
    await prisma.user.delete({ where: { id } });
    await logAudit(adminId, 'ADMIN_USER_DELETED', 'User', id, { email: target.email }, req.ip, req.headers['user-agent']);
    return reply.send({ message: 'User deleted successfully' });
  });

  // System settings (sign-ups, maintenance mode).
  app.get('/settings', async (_req, reply) => reply.send({ settings: await getSettings() }));

  app.patch('/settings', async (req, reply) => {
    const patch = z.object({
      signupsEnabled: z.boolean().optional(),
      maintenanceMode: z.boolean().optional(),
      maintenanceMessage: z.string().trim().max(300).optional(),
    }).parse(req.body);
    const settings = await updateSettings(patch, req.user!.id);
    await logAudit(req.user!.id, 'ADMIN_SETTINGS_UPDATED', 'SystemSetting', undefined, patch, req.ip, req.headers['user-agent']);
    return reply.send({ settings });
  });

  // Analytics - Usage over time
  app.get('/analytics/usage', async (req, reply) => {
      const usage = await prisma.usageLog.findMany({
          orderBy: { month: 'asc' },
          take: 12
      });
      return reply.send({ usage });
  });

  // Platform summary metrics for analytics dashboard
  app.get('/analytics/summary', async (_req, reply) => {
    const totalUsers = await prisma.user.count();
    const paidUsers = await prisma.user.count({
      where: { plan: { not: 'FREE' } },
    });

    const sessionMessageCounts = await prisma.chatSession.findMany({
      select: { _count: { select: { messages: true } } },
    });

    const avgChatLength = sessionMessageCounts.length > 0
      ? sessionMessageCounts.reduce((sum, session) => sum + session._count.messages, 0) / sessionMessageCounts.length
      : 0;

    const planDistribution = await prisma.user.groupBy({
      by: ['plan'],
      _count: { plan: true },
    });

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const recentQuestions = await prisma.usageLog.aggregate({
      where: { month: { gte: thirtyDaysAgo.toISOString().slice(0, 7) } },
      _sum: { questionsUsed: true },
    });

    return reply.send({
      totalUsers,
      paidUsers,
      conversionRate: totalUsers > 0 ? Math.round((paidUsers / totalUsers) * 1000) / 10 : 0,
      avgChatLength: Math.round(avgChatLength * 10) / 10,
      questionsLast30Days: recentQuestions._sum.questionsUsed ?? 0,
      planDistribution: planDistribution.map((entry) => ({
        plan: entry.plan,
        count: entry._count.plan,
      })),
    });
  });

  // NEW: Growth Analytics (Daily stats for last 30 days)
  app.get('/analytics/growth', async (req, reply) => {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    
    // Fetch individual records since we need to group by day
    const users = await prisma.user.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { createdAt: true }
    });

    const docs = await prisma.document.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { createdAt: true }
    });

    const messages = await prisma.message.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { createdAt: true }
    });

    // Helper to group by date string YYYY-MM-DD
    const groupByDay = (data: any[]) => {
      const groups: Record<string, number> = {};
      data.forEach(item => {
        const day = item.createdAt.toISOString().split('T')[0];
        groups[day] = (groups[day] || 0) + 1;
      });
      return groups;
    };

    const userGrowth = groupByDay(users);
    const docGrowth = groupByDay(docs);
    const messageGrowth = groupByDay(messages);

    // Generate last 30 days array to ensure no gaps
    const history = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const day = d.toISOString().split('T')[0];
      history.push({
        date: day,
        users: userGrowth[day] || 0,
        documents: docGrowth[day] || 0,
        messages: messageGrowth[day] || 0
      });
    }

    return reply.send({ history });
  });

  // NEW: Audit Logs - Browse system activity
  app.get('/logs', async (req, reply) => {
    const query = z.object({
      search: z.string().optional(),
      page: z.coerce.number().int().min(1).optional().default(1),
      limit: z.coerce.number().int().min(1).max(100).optional().default(50),
    }).parse(req.query);

    const skip = (query.page - 1) * query.limit;

    const logs = await prisma.auditLog.findMany({
      where: query.search ? {
        OR: [
          { action: { contains: query.search, mode: 'insensitive' } },
          { actorId: { contains: query.search, mode: 'insensitive' } },
          { targetType: { contains: query.search, mode: 'insensitive' } },
        ]
      } : {},
      skip,
      take: query.limit,
      orderBy: { createdAt: 'desc' }
    });

    const total = await prisma.auditLog.count({
      where: query.search ? {
        OR: [
          { action: { contains: query.search, mode: 'insensitive' } },
          { actorId: { contains: query.search, mode: 'insensitive' } },
          { targetType: { contains: query.search, mode: 'insensitive' } },
        ]
      } : {}
    });

    return reply.send({
      logs,
      total,
      pages: Math.ceil(total / query.limit)
    });
  });
  
  // NEW: Ingestion Dead-Letter Queue - Triage failed background jobs
  app.get('/queue/dead-letter', async (req, reply) => {
    const { getDeadLetterJobs } = await import('../services/queue');
    const jobs = await getDeadLetterJobs();
    return reply.send({ jobs });
  });

  app.post('/queue/dead-letter/retry/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { retryDeadLetterJob } = await import('../services/queue');
    if (!(await retryDeadLetterJob(id))) return reply.code(404).send({ error: 'Job not found. It may already have been retried.' });
    return reply.send({ message: 'Job rescheduled for processing' });
  });
}
