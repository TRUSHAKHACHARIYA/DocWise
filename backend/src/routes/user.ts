import { generateTokens, setRefreshCookie } from '../utils/auth';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { prisma } from '../utils/prisma';
import { requireAuth } from '../middleware/auth';
import { deleteFile, getAvatarUrl, uploadAvatar } from '../services/fileStorage';
import { purgeUserFiles } from '../services/userCleanup';
import multipart from '@fastify/multipart';
import { validateUploadSignature } from '../utils/uploadSecurity';
import { cancelActiveSubscription } from '../services/billing';
import { getCurrentMonth, getEffectiveLimits, getUserStorageUsedBytes, isInTrial } from '../services/usage';

const AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export async function changePassword(req: FastifyRequest, reply: FastifyReply) {
  const { currentPassword, newPassword } = z.object({
    currentPassword: z.string(),
    newPassword: z.string().min(8)
  }).parse(req.body);

  const user = await prisma.user.findUnique({
    where: { id: req.user!.id }
  });

  if (!user) return reply.code(404).send({ error: 'User not found' });

  const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isValid) return reply.code(401).send({ error: 'Invalid current password' });

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, passwordChangedAt: new Date(Date.now() - 1000) }
  });

  // Other sessions end (their refresh tokens predate passwordChangedAt);
  // keep this one signed in with a fresh refresh token.
  const tokens = generateTokens(user.id, user.role);
  setRefreshCookie(reply, tokens.refreshToken);

  return reply.send({ message: 'Password updated successfully', accessToken: tokens.accessToken });
}

export async function userRoutes(app: FastifyInstance) {
  app.register(multipart, { limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } });
  app.addHook('preHandler', requireAuth);

  // Notification preferences.
  app.patch('/preferences', async (req, reply) => {
    const { notifyByEmail } = z.object({ notifyByEmail: z.boolean() }).parse(req.body);
    const user = await prisma.user.update({ where: { id: req.user!.id }, data: { notifyByEmail }, select: { notifyByEmail: true } });
    return reply.send({ preferences: user });
  });

  // Upload or replace the profile picture.
  app.post('/avatar', async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'No image uploaded' });
    if (!AVATAR_TYPES.has(file.mimetype)) {
      return reply.code(400).send({ error: 'Use a PNG, JPG or WebP image' });
    }
    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch {
      return reply.code(400).send({ error: 'Image must be 2 MB or smaller' });
    }
    if (file.file.truncated || buffer.length > AVATAR_MAX_BYTES) {
      return reply.code(400).send({ error: 'Image must be 2 MB or smaller' });
    }
    if (!validateUploadSignature(buffer, file.mimetype)) {
      return reply.code(400).send({ error: 'That file is not a valid image' });
    }

    const userId = req.user!.id;
    const previous = await prisma.user.findUnique({ where: { id: userId }, select: { avatarKey: true } });
    try {
      const avatarKey = await uploadAvatar(buffer, file.mimetype, userId);
      await prisma.user.update({ where: { id: userId }, data: { avatarKey } });
      if (previous?.avatarKey) await deleteFile(previous.avatarKey).catch(() => {});
      return reply.send({ avatarUrl: await getAvatarUrl(avatarKey) });
    } catch (error) {
      app.log.error(error);
      return reply.code(500).send({ error: 'Could not save the image' });
    }
  });

  app.delete('/avatar', async (req, reply) => {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { avatarKey: true } });
    if (user?.avatarKey) {
      await prisma.user.update({ where: { id: userId }, data: { avatarKey: null } });
      await deleteFile(user.avatarKey).catch(() => {});
    }
    return reply.send({ avatarUrl: null });
  });

  // Get current user profile + usage
  app.get('/me', async (req, reply) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        name: true,
        plan: true,
        role: true,
        verifiedAt: true,
        trialEndsAt: true,
        avatarKey: true,
        notifyByEmail: true,
        subscription: true
      }
    });

    if (!user) return reply.code(404).send({ error: 'User not found' });

    // Fetch usage for current month
    const month = getCurrentMonth();
    const usage = await prisma.usageLog.findUnique({
      where: { userId_month: { userId: user.id, month } }
    });

    const inTrial = isInTrial(user);
    const currentLimit = getEffectiveLimits(user);
    const storageUsedBytes = await getUserStorageUsedBytes(user.id);

    return reply.send({
      user: {
          id: user.id,
          email: user.email,
          name: user.name,
          plan: user.plan,
          role: user.role,
          verifiedAt: user.verifiedAt,
          trialEndsAt: user.trialEndsAt,
          avatarUrl: await getAvatarUrl(user.avatarKey),
          notifyByEmail: user.notifyByEmail,
          inTrial
      },
      usage: {
          questionsUsed: usage?.questionsUsed || 0,
          questionsLimit: currentLimit.maxQuestions,
          docsUploaded: usage?.docsUploaded || 0,
          docsLimit: currentLimit.maxDocs,
          storageUsedMB: Math.round((storageUsedBytes / (1024 * 1024)) * 100) / 100,
          storageLimitMB: currentLimit.maxStorageMB,
          plan: inTrial ? 'trial' : user.plan.toLowerCase()
      }
    });
  });

  // Update profile
  app.patch('/profile', async (req, reply) => {
    const { name } = z.object({
      name: z.string().trim().min(2).max(100)
    }).parse(req.body);

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: { name },
      // Never the whole row: it holds the password hash and reset tokens.
      select: { id: true, email: true, name: true, plan: true, role: true },
    });

    return reply.send({ user });
  });

  // Kept for older clients; new ones call /api/auth/change-password.
  app.post('/change-password', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, changePassword);

  // Get API keys
  app.get('/api-keys', async (req, reply) => {
      const keys = await prisma.apiKey.findMany({
          where: { userId: req.user!.id, revokedAt: null },
          omit: { keyHash: true }
      });
      return reply.send({ keys });
  });

  // Get user activity logs
  app.get('/activity', async (req, reply) => {
    const logs = await prisma.auditLog.findMany({
      where: { actorId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 20
    });
    return reply.send({ logs });
  });

  // Permanently delete account and all associated data
  app.delete('/account', async (req, reply) => {
    const userId = req.user!.id;
    const { password } = z.object({
      password: z.string().min(1),
    }).parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return reply.code(404).send({ error: 'User not found' });
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      return reply.code(401).send({ error: 'Invalid password' });
    }

    try {
      await cancelActiveSubscription(userId);
    } catch (error: any) {
      app.log.error({ err: error?.response?.data || error }, 'Could not cancel subscription before account deletion');
      return reply.code(502).send({ error: 'We could not cancel your subscription, so your account was not deleted. Please try again or contact support.' });
    }

    await purgeUserFiles(userId);

    await prisma.auditLog.create({
      data: {
        actorId: userId,
        action: 'ACCOUNT_DELETED',
        targetType: 'USER',
        targetId: userId,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
    });

    await prisma.user.delete({ where: { id: userId } });

    reply.clearCookie('refresh_token', { path: '/api/auth/refresh' });
    return reply.send({ message: 'Account deleted successfully' });
  });
}
