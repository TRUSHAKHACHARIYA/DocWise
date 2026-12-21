import { Prisma } from '@prisma/client';
import { prisma } from '../utils/prisma';

/**
 * Team sharing rules.
 * - A workspace's owner is Workspace.userId; others are ACTIVE WorkspaceMember rows.
 * - A document is shared with everyone in a workspace when it sits in one of
 *   that workspace's folders.
 * - Anyone with access can read a shared document and ask about it; only its
 *   uploader can delete, re-process or move it.
 * - EDITORs (and the owner) can create folders in the workspace and put their
 *   own documents there; VIEWERs can only read and ask.
 */
export type WorkspaceRole = 'OWNER' | 'EDITOR' | 'VIEWER';

export const MEMBER_ROLES = ['EDITOR', 'VIEWER'] as const;

/** Workspaces the user owns or is an active member of. */
export function accessibleWorkspaceWhere(userId: string): Prisma.WorkspaceWhereInput {
  return { OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] };
}

/** Documents the user may read: their own, plus those in folders of accessible workspaces. */
export function accessibleDocumentWhere(userId: string): Prisma.DocumentWhereInput {
  return { OR: [{ userId }, { folder: { workspace: accessibleWorkspaceWhere(userId) } }] };
}

export async function workspaceRole(userId: string, workspaceId: string): Promise<WorkspaceRole | null> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { userId: true, members: { where: { userId, status: 'ACTIVE' }, select: { role: true } } },
  });
  if (!workspace) return null;
  if (workspace.userId === userId) return 'OWNER';
  const role = workspace.members[0]?.role;
  return role === 'EDITOR' || role === 'VIEWER' ? role : null;
}

export const canEdit = (role: WorkspaceRole | null) => role === 'OWNER' || role === 'EDITOR';

/** Throws a 400 error if any id isn't readable by the user. Returns de-duplicated ids. */
export async function ensureAccessibleDocuments(userId: string, documentIds: string[]): Promise<string[]> {
  const unique = [...new Set(documentIds)];
  if (unique.length === 0) return unique;
  const found = await prisma.document.findMany({
    where: { AND: [{ id: { in: unique } }, accessibleDocumentWhere(userId)] },
    select: { id: true },
  });
  if (found.length !== unique.length) {
    const ok = new Set(found.map((d) => d.id));
    const error = new Error(`One or more documents are not available to this account: ${unique.filter((id) => !ok.has(id)).join(', ')}`);
    (error as any).statusCode = 400;
    throw error;
  }
  return unique;
}

/** The subset of ids the user can still read (e.g. after leaving a workspace). */
export async function filterAccessibleDocuments(userId: string, documentIds: string[]): Promise<string[]> {
  if (documentIds.length === 0) return [];
  const found = await prisma.document.findMany({
    where: { AND: [{ id: { in: documentIds } }, accessibleDocumentWhere(userId)] },
    select: { id: true },
  });
  const ok = new Set(found.map((d) => d.id));
  return documentIds.filter((id) => ok.has(id));
}

/** Document ids cited by a stored message's sources (JSON array, possibly string-encoded). */
function storedSourceDocumentIds(raw: unknown): string[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((c: any) => c?.documentId)
    .filter((id: unknown): id is string => typeof id === 'string');
}

/**
 * Drops cached, document-derived chat messages the user can no longer read
 * (e.g. after being removed from a workspace). An assistant message is dropped
 * when any document it cites still exists but is no longer accessible; the
 * user question that prompted it is dropped too so history stays well-formed.
 * Messages citing documents that were deleted outright are left unchanged.
 */
export async function filterAccessibleMessages<T extends { role: string; sources?: unknown }>(
  userId: string,
  messages: T[],
): Promise<T[]> {
  const cited = new Map<number, string[]>();
  const allIds = new Set<string>();
  messages.forEach((m, i) => {
    if (m.role === 'USER') return;
    const ids = storedSourceDocumentIds(m.sources);
    if (ids.length > 0) {
      cited.set(i, ids);
      ids.forEach((id) => allIds.add(id));
    }
  });
  if (allIds.size === 0) return messages;

  const ids = [...allIds];
  const [existing, accessible] = await Promise.all([
    prisma.document.findMany({ where: { id: { in: ids } }, select: { id: true } }),
    prisma.document.findMany({ where: { AND: [{ id: { in: ids } }, accessibleDocumentWhere(userId)] }, select: { id: true } }),
  ]);
  const existingSet = new Set(existing.map((d) => d.id));
  const accessibleSet = new Set(accessible.map((d) => d.id));
  const revoked = new Set(ids.filter((id) => existingSet.has(id) && !accessibleSet.has(id)));
  if (revoked.size === 0) return messages;

  const result: T[] = [];
  messages.forEach((m, i) => {
    const docs = cited.get(i);
    if (docs && docs.some((id) => revoked.has(id))) {
      if (result.length > 0 && result[result.length - 1].role === 'USER') result.pop();
      return;
    }
    result.push(m);
  });
  return result;
}

/** A folder the user may put documents into / create in: own folder, or a folder of a workspace they can edit. */
export async function canWriteFolder(userId: string, folderId: string): Promise<boolean> {
  const folder = await prisma.folder.findUnique({ where: { id: folderId }, select: { userId: true, workspaceId: true } });
  if (!folder) return false;
  if (folder.workspaceId) return canEdit(await workspaceRole(userId, folder.workspaceId));
  return folder.userId === userId;
}
