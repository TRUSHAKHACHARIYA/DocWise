import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { requireVerified } from '../middleware/auth';
import { accessibleWorkspaceWhere, MEMBER_ROLES, workspaceRole } from '../services/workspaceAccess';
import { notify } from '../services/notifications';
import { sendWorkspaceInviteEmail } from '../services/email';
import { logAudit } from '../services/audit';

const workspaceInclude = (userId: string) => ({
  _count: { select: { folders: true } },
  user: { select: { id: true, name: true, email: true } },
  members: { where: { status: 'ACTIVE' }, select: { id: true, userId: true, role: true } },
  folders: {
    include: { _count: { select: { documents: true } } },
    orderBy: { name: 'asc' as const },
  },
});

/** Shape a workspace for the client, with the caller's role. */
function present(userId: string, w: any) {
  const role = w.userId === userId ? 'OWNER' : w.members.find((m: any) => m.userId === userId)?.role ?? null;
  return {
    id: w.id,
    name: w.name,
    description: w.description,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
    owner: { id: w.user.id, name: w.user.name },
    role,
    memberCount: w.members.length + 1,
    _count: w._count,
    folders: w.folders,
  };
}

export async function workspaceRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireVerified);

  // Owned and shared workspaces.
  app.get('/', async (req, reply) => {
    const userId = req.user!.id;
    const workspaces = await prisma.workspace.findMany({
      where: accessibleWorkspaceWhere(userId),
      orderBy: { updatedAt: 'desc' },
      include: workspaceInclude(userId),
    });
    return reply.send({ workspaces: workspaces.map((w) => present(userId, w)) });
  });

  app.post('/', async (req, reply) => {
    const userId = req.user!.id;
    const { name, description } = z.object({
      name: z.string().min(1).max(100).trim(),
      description: z.string().max(500).optional(),
    }).parse(req.body);

    const workspace = await prisma.workspace.create({ data: { userId, name, description }, include: workspaceInclude(userId) });
    return reply.code(201).send({ workspace: present(userId, workspace) });
  });

  app.patch('/:id', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const body = z.object({
      name: z.string().min(1).max(100).trim().optional(),
      description: z.string().max(500).nullable().optional(),
    }).parse(req.body);

    const workspace = await prisma.workspace.findFirst({ where: { id, userId } });
    if (!workspace) return reply.code(404).send({ error: 'Workspace not found' });

    const updated = await prisma.workspace.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
      },
      include: workspaceInclude(userId),
    });
    return reply.send({ workspace: present(userId, updated) });
  });

  app.delete('/:id', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const workspace = await prisma.workspace.findFirst({ where: { id, userId } });
    if (!workspace) return reply.code(404).send({ error: 'Workspace not found' });
    await prisma.workspace.delete({ where: { id } });
    return reply.send({ success: true });
  });

  // ---- Members ----------------------------------------------------------

  // Everyone in the workspace can see who else is in it.
  app.get('/:id/members', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const role = await workspaceRole(userId, id);
    if (!role) return reply.code(404).send({ error: 'Workspace not found' });

    const workspace = await prisma.workspace.findUnique({
      where: { id },
      select: {
        user: { select: { id: true, name: true, email: true } },
        members: { orderBy: { createdAt: 'asc' }, select: { id: true, email: true, role: true, status: true, createdAt: true, user: { select: { id: true, name: true } } } },
      },
    });
    const members = role === 'OWNER' ? workspace!.members : workspace!.members.filter((m) => m.status === 'ACTIVE');
    return reply.send({ yourRole: role, owner: workspace!.user, members });
  });

  // Owner invites someone by email.
  app.post('/:id/members', async (req, reply) => {
    const userId = req.user!.id;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { email: rawEmail, role } = z.object({
      email: z.string().email(),
      role: z.enum(MEMBER_ROLES).default('VIEWER'),
    }).parse(req.body);
    const email = rawEmail.trim().toLowerCase();

    const workspace = await prisma.workspace.findFirst({ where: { id, userId }, include: { user: { select: { email: true, name: true } } } });
    if (!workspace) return reply.code(404).send({ error: 'Workspace not found' });
    if (email === workspace.user.email.toLowerCase()) return reply.code(400).send({ error: 'You already own this workspace.' });
    if (await prisma.workspaceMember.findUnique({ where: { workspaceId_email: { workspaceId: id, email } } })) {
      return reply.code(409).send({ error: 'That person is already invited or a member.' });
    }

    const member = await prisma.workspaceMember.create({
      data: { workspaceId: id, email, role, invitedById: userId },
      select: { id: true, email: true, role: true, status: true, createdAt: true },
    });
    await logAudit(userId, 'WORKSPACE_MEMBER_INVITED', 'Workspace', id, { email, role }, req.ip, req.headers['user-agent']);

    const invitee = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } });
    if (invitee) {
      await notify(invitee.id, { type: 'WORKSPACE_INVITE', title: `Invitation to "${workspace.name}"`, body: `${workspace.user.name} invited you as ${role === 'EDITOR' ? 'an editor' : 'a viewer'}.`, link: '/workspaces' });
    }
    let emailSent = true;
    try {
      await sendWorkspaceInviteEmail(email, workspace.user.name, workspace.name, role);
    } catch (err) {
      emailSent = false;
      app.log.warn({ err }, 'Workspace invite email failed');
    }
    return reply.code(201).send({ member, emailSent });
  });

  // Owner changes a member's role.
  app.patch('/:id/members/:memberId', async (req, reply) => {
    const userId = req.user!.id;
    const { id, memberId } = z.object({ id: z.string().uuid(), memberId: z.string().uuid() }).parse(req.params);
    const { role } = z.object({ role: z.enum(MEMBER_ROLES) }).parse(req.body);
    if (!(await prisma.workspace.findFirst({ where: { id, userId } }))) return reply.code(404).send({ error: 'Workspace not found' });
    const member = await prisma.workspaceMember.findFirst({ where: { id: memberId, workspaceId: id } });
    if (!member) return reply.code(404).send({ error: 'Member not found' });
    const updated = await prisma.workspaceMember.update({ where: { id: memberId }, data: { role }, select: { id: true, email: true, role: true, status: true } });
    return reply.send({ member: updated });
  });

  // Owner removes a member or cancels an invite; a member can remove themselves (leave).
  app.delete('/:id/members/:memberId', async (req, reply) => {
    const userId = req.user!.id;
    const { id, memberId } = z.object({ id: z.string().uuid(), memberId: z.string().uuid() }).parse(req.params);
    const member = await prisma.workspaceMember.findFirst({ where: { id: memberId, workspaceId: id }, include: { workspace: { select: { userId: true } } } });
    if (!member || (member.workspace.userId !== userId && member.userId !== userId)) {
      return reply.code(404).send({ error: 'Member not found' });
    }
    await prisma.workspaceMember.delete({ where: { id: memberId } });
    await logAudit(userId, member.userId === userId ? 'WORKSPACE_LEFT' : 'WORKSPACE_MEMBER_REMOVED', 'Workspace', id, { email: member.email }, req.ip, req.headers['user-agent']);
    return reply.send({ success: true });
  });

  // ---- Invitations for the signed-in user --------------------------------

  app.get('/invitations', async (req, reply) => {
    const me = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
    const invitations = await prisma.workspaceMember.findMany({
      where: { email: me!.email.toLowerCase(), status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, role: true, createdAt: true, workspace: { select: { id: true, name: true, user: { select: { name: true } } } } },
    });
    return reply.send({ invitations });
  });

  app.post('/invitations/:memberId/:action', async (req, reply) => {
    const userId = req.user!.id;
    const { memberId, action } = z.object({ memberId: z.string().uuid(), action: z.enum(['accept', 'decline']) }).parse(req.params);
    const me = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    const invite = await prisma.workspaceMember.findFirst({ where: { id: memberId, email: me!.email.toLowerCase(), status: 'PENDING' } });
    if (!invite) return reply.code(404).send({ error: 'Invitation not found' });

    if (action === 'decline') {
      await prisma.workspaceMember.delete({ where: { id: memberId } });
      return reply.send({ success: true });
    }
    await prisma.workspaceMember.update({ where: { id: memberId }, data: { status: 'ACTIVE', userId, acceptedAt: new Date() } });
    await logAudit(userId, 'WORKSPACE_JOINED', 'Workspace', invite.workspaceId, { role: invite.role }, req.ip, req.headers['user-agent']);
    return reply.send({ success: true, workspaceId: invite.workspaceId });
  });
}
