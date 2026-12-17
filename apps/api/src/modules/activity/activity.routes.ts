import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, parsePagination, toMeta, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';

export const activityRouter = Router();
activityRouter.use(requirePermission('activity.read'));

// GET /api/activity?page — audit log (org-scoped)
activityRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where: Record<string, unknown> = { organizationId: orgId };
    if (typeof req.query.entityType === 'string' && req.query.entityType) where.entityType = req.query.entityType;
    if (typeof req.query.action === 'string' && req.query.action) where.action = { contains: req.query.action };

    const [total, logs] = await Promise.all([
      prisma.activityLog.count({ where }),
      prisma.activityLog.findMany({
        where,
        include: { user: { select: { id: true, fullName: true, role: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);
    ok(res, logs, { meta: toMeta(total, page, limit) });
  })
);
