import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { requireVerified } from '../middleware/auth';
import { accessibleWorkspaceWhere, canEdit, workspaceRole } from '../services/workspaceAccess';

export async function folderRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireVerified);

  app.get('/', async (req, reply) => {
    const userId = req.user!.id;
    const { workspaceId } = z.object({
      workspaceId: z.string().uuid().optional(),
    }).parse(req.query);

    // Own folders plus folders of workspaces shared with the user.
    const folders = await prisma.folder.findMany({
      where: {
        AND: [
          { OR: [{ userId }, { workspace: accessibleWorkspaceWhere(userId) }] },
          workspaceId ? { workspaceId } : {},
        ],
      },
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { documents: true } },
        workspace: { select: { id: true, name: true, userId: true, members: { where: { userId, status: 'ACTIVE' }, select: { role: true } } } },
      },
    });

    return reply.send({
      folders: folders.map(({ workspace, ...f }) => {
        const role = !workspace ? null : workspace.userId === userId ? 'OWNER' : workspace.members[0]?.role ?? null;
        return {
          ...f,
          workspace: workspace ? { id: workspace.id, name: workspace.name } : null,
          isOwner: f.userId === userId,
          // Whether the user can put their documents into this folder.
          canAddDocuments: workspace ? role === 'OWNER' || role === 'EDITOR' : f.userId === userId,
        };
      }),
    });
  });

  app.post('/', async (req, reply) => {
    const userId = req.user!.id;
    const { name, workspaceId } = z.object({
      name: z.string().min(1).max(100).trim(),
      workspaceId: z.string().uuid().optional(),
    }).parse(req.body);

    if (workspaceId && !canEdit(await workspaceRole(userId, workspaceId))) {
      return reply.code(404).send({ error: 'Workspace not found' });
    }

    const folder = await prisma.folder.create({
      data: { userId, name, workspaceId },
      include: { _count: { select: { documents: true } } },
    });

    return reply.code(201).send({ folder });
  });

  app.patch('/:id', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const body = z.object({
      name: z.string().min(1).max(100).trim().optional(),
      workspaceId: z.string().uuid().nullable().optional(),
    }).parse(req.body);

    const folder = await prisma.folder.findFirst({ where: { id, userId } });
    if (!folder) {
      return reply.code(404).send({ error: 'Folder not found' });
    }

    if (body.workspaceId && !canEdit(await workspaceRole(userId, body.workspaceId))) {
      return reply.code(404).send({ error: 'Workspace not found' });
    }

    const updated = await prisma.folder.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.workspaceId !== undefined ? { workspaceId: body.workspaceId } : {}),
      },
      include: {
        _count: { select: { documents: true } },
        workspace: { select: { id: true, name: true } },
      },
    });

    return reply.send({ folder: updated });
  });

  app.delete('/:id', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };

    // The folder's creator or the owner of its workspace may delete it.
    const folder = await prisma.folder.findFirst({ where: { id, OR: [{ userId }, { workspace: { userId } }] } });
    if (!folder) {
      return reply.code(404).send({ error: 'Folder not found' });
    }

    await prisma.folder.delete({ where: { id } });
    return reply.send({ success: true });
  });
}
