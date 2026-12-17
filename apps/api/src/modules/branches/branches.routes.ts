import { assertLimit } from '../../lib/plan';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, resolveOrganizationId, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';

/**
 * Branches (filiallar). Every signed-in user may list them (the top-bar
 * branch picker needs it); creating/editing/deleting needs settings.manage.
 */
export const branchesRouter = Router();

const branchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().max(300).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  isActive: z.boolean().optional(),
});

// GET /api/branches
branchesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const branches = await prisma.branch.findMany({
      // Branch-restricted staff only see (and can pick) their own branches.
      where: { organizationId: orgId, deletedAt: null, ...(req.user!.branchIds ? { id: { in: req.user!.branchIds } } : {}) },
      include: {
        _count: {
          select: {
            students: { where: { deletedAt: null } },
            groups: { where: { deletedAt: null } },
            leads: { where: { deletedAt: null } },
            rooms: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    ok(
      res,
      branches.map(({ _count, ...b }) => ({
        ...b,
        studentsCount: _count.students,
        groupsCount: _count.groups,
        leadsCount: _count.leads,
        roomsCount: _count.rooms,
      }))
    );
  })
);

// POST /api/branches
branchesRouter.post(
  '/',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = branchSchema.parse(req.body);
    await assertLimit(orgId, 'branches');
    const branch = await prisma.branch.create({
      data: {
        organizationId: orgId,
        name: input.name,
        address: input.address || null,
        phone: input.phone || null,
        isActive: input.isActive ?? true,
      },
    });
    await logActivity(req.user!, { action: 'branch.created', entityType: 'Branch', entityId: branch.id, meta: { name: branch.name } }, req.ip ?? undefined);
    created(res, branch, 'Branch created');
  })
);

async function getOrgBranch(orgId: string | undefined, id: string) {
  const branch = await prisma.branch.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
  if (!branch) throw new NotFoundError('Branch not found');
  return branch;
}

// PATCH /api/branches/:id
branchesRouter.patch(
  '/:id',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgBranch(orgId, req.params.id);
    const input = branchSchema.partial().parse(req.body);
    const branch = await prisma.branch.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        address: input.address === undefined ? undefined : input.address || null,
        phone: input.phone === undefined ? undefined : input.phone || null,
        isActive: input.isActive,
      },
    });
    await logActivity(
      req.user!,
      { action: 'branch.updated', entityType: 'Branch', entityId: branch.id, meta: { before: existing, after: branch } },
      req.ip ?? undefined
    );
    ok(res, branch, { message: 'Branch updated' });
  })
);

// DELETE /api/branches/:id — soft delete; its records become "unassigned".
branchesRouter.delete(
  '/:id',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgBranch(orgId, req.params.id);
    const where = { branchId: existing.id, organizationId: existing.organizationId };
    await prisma.$transaction([
      prisma.student.updateMany({ where, data: { branchId: null } }),
      prisma.lead.updateMany({ where, data: { branchId: null } }),
      prisma.group.updateMany({ where, data: { branchId: null } }),
      prisma.room.updateMany({ where, data: { branchId: null } }),
      prisma.branch.update({ where: { id: existing.id }, data: { deletedAt: new Date(), isActive: false } }),
    ]);
    await logActivity(req.user!, { action: 'branch.deleted', entityType: 'Branch', entityId: existing.id, meta: { name: existing.name } }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Branch deleted' });
  })
);
