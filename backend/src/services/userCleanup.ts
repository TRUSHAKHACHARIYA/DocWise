import { prisma } from '../utils/prisma';
import { logger } from '../utils/logger';
import { deleteFile } from './fileStorage';
import { deleteVectorsByDocumentId } from './vectorStore';

/**
 * Remove a user's stored files (documents, avatar) and search-index entries.
 * Best effort: a storage error is logged, not thrown, so the account can
 * still be deleted. Call before deleting the user row.
 */
export async function purgeUserFiles(userId: string): Promise<void> {
  const [documents, user] = await Promise.all([
    prisma.document.findMany({ where: { userId }, select: { id: true, s3Key: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { avatarKey: true } }),
  ]);
  await Promise.all(
    documents.map(async (doc) => {
      try {
        if (doc.s3Key.startsWith('users/')) await deleteFile(doc.s3Key);
        await deleteVectorsByDocumentId(userId, doc.id);
      } catch (error: any) {
        logger.warn('Failed to clean up document during user deletion', { userId, documentId: doc.id, error: error?.message });
      }
    }),
  );
  if (user?.avatarKey) await deleteFile(user.avatarKey).catch(() => {});
}
