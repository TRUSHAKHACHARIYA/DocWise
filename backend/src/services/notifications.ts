import { prisma } from '../utils/prisma';
import { logger } from '../utils/logger';
import { sendNotificationEmail } from './email';

export type NotificationType = 'DOCUMENT_READY' | 'DOCUMENT_FAILED' | 'WORKSPACE_INVITE';

/**
 * Record an in-app notification and, if the user opted in, email a copy.
 * Never throws: a notification problem must not fail document processing.
 */
export async function notify(userId: string, n: { type: NotificationType; title: string; body?: string; link?: string }) {
  try {
    await prisma.notification.create({ data: { userId, type: n.type, title: n.title, body: n.body ?? null, link: n.link ?? null } });
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, notifyByEmail: true } });
    if (user?.notifyByEmail) {
      await sendNotificationEmail(user.email, user.name, n.title, n.body ?? null, n.link ?? null).catch((err) =>
        logger.warn('Notification email failed', { userId, error: err?.message }),
      );
    }
  } catch (err: any) {
    logger.warn('Could not record notification', { userId, error: err?.message });
  }
}

export async function notifyDocumentStatus(documentId: string, outcome: 'READY' | 'FAILED', reason?: string) {
  const doc = await prisma.document.findUnique({ where: { id: documentId }, select: { userId: true, name: true } }).catch(() => null);
  if (!doc) return;
  if (outcome === 'READY') {
    await notify(doc.userId, { type: 'DOCUMENT_READY', title: `"${doc.name}" is ready`, body: 'You can now ask questions about it.', link: '/documents' });
  } else {
    await notify(doc.userId, {
      type: 'DOCUMENT_FAILED',
      title: `"${doc.name}" could not be processed`,
      body: reason ? `Reason: ${reason.slice(0, 300)}` : 'Open the document to see why, then re-process it.',
      link: '/documents',
    });
  }
}
