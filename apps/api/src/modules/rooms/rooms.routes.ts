import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, resolveOrganizationId, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, NotFoundError, ConflictError } from '../../lib/errors';
import { assertBranch, assertBranchAccess, branchForCreate, branchScopeOf } from '../../lib/branch';

export const roomsRouter = Router();
roomsRouter.use(requirePermission('groups.read'));

const roomSchema = z.object({
  name: z.string().trim().min(1).max(80),
  capacity: z.coerce.number().int().positive().optional().nullable(),
  branchId: z.string().trim().max(40).optional().nullable(),
});

roomsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const scope = branchScopeOf(req);
    const rooms = await prisma.room.findMany({
      // With a branch selected: that branch's rooms plus rooms not tied to any branch.
      where: { organizationId: orgId, ...(scope ? { OR: [{ branchId: { in: scope.ids } }, { branchId: null }] } : {}) },
      include: {
        branch: { select: { id: true, name: true } }, _count: { select: { groups: { where: { deletedAt: null, status: 'ACTIVE' } } } } },
      orderBy: { name: 'asc' },
    });
    ok(res, rooms.map((r) => ({ ...r, groupsCount: r._count.groups, _count: undefined })));
  })
);

roomsRouter.post(
  '/',
  requirePermission('rooms.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = roomSchema.parse(req.body);
    const branchId = branchForCreate(req, input.branchId);
    // a room without a branch belongs to the whole centre: only someone who sees every branch adds one
    if (req.user!.branchIds && !branchId) throw new BadRequestError('Choose a branch');
    await assertBranch(orgId, branchId, req);
    const room = await prisma.room.create({
      data: { organizationId: orgId, branchId, name: input.name, capacity: input.capacity ?? null },
    });
    created(res, room, 'Room created');
  })
);

roomsRouter.patch(
  '/:id',
  requirePermission('rooms.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await prisma.room.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    if (!existing) throw new NotFoundError('Room not found');
    const input = roomSchema.partial().parse(req.body);
    // someone tied to branches edits only their own rooms, and cannot make one belong to the whole centre
    if (req.user!.branchIds) {
      if (!existing.branchId) throw new NotFoundError('Room not found');
      assertBranchAccess(req, existing.branchId);
      if (input.branchId !== undefined && !input.branchId) throw new BadRequestError('Choose a branch');
    }
    if (input.branchId) await assertBranch(existing.organizationId, input.branchId, req);
    const room = await prisma.room.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        capacity: input.capacity === undefined ? undefined : input.capacity ?? null,
        branchId: input.branchId === undefined ? undefined : input.branchId || null,
      },
    });
    ok(res, room, { message: 'Room updated' });
  })
);

roomsRouter.delete(
  '/:id',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await prisma.room.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    if (!existing) throw new NotFoundError('Room not found');
    const lessonsCount = await prisma.lesson.count({ where: { roomId: existing.id } });
    const groupsCount = await prisma.group.count({ where: { roomId: existing.id, deletedAt: null } });
    if (lessonsCount > 0 || groupsCount > 0) {
      throw new ConflictError('Room is used by groups or lessons and cannot be deleted');
    }
    await prisma.room.delete({ where: { id: existing.id } });
    ok(res, { deleted: true }, { message: 'Room deleted' });
  })
);
