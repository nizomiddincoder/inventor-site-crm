import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, parsePagination, toMeta } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError } from '../../lib/errors';

export const notificationsRouter = Router();
notificationsRouter.use(requirePermission('notifications.read'));

// GET /api/notifications?unread=1&page
notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const { page, limit, skip, take } = parsePagination(req.query);
    const where: Record<string, unknown> = { userId };
    if (req.query.unread === '1' || req.query.unread === 'true') where.readAt = null;

    const [total, items, unreadCount] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    ok(res, items, { meta: { ...toMeta(total, page, limit), unreadCount } as never });
  })
);

// GET /api/notifications/unread-count
notificationsRouter.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const count = await prisma.notification.count({
      where: { userId: req.user!.id, readAt: null },
    });
    ok(res, { count });
  })
);

// PATCH /api/notifications/:id/read
notificationsRouter.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const existing = await prisma.notification.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!existing) throw new NotFoundError('Notification not found');
    await prisma.notification.update({
      where: { id: existing.id },
      data: { readAt: new Date() },
    });
    ok(res, { read: true });
  })
);

// POST /api/notifications/read-all
notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const r = await prisma.notification.updateMany({
      where: { userId: req.user!.id, readAt: null },
      data: { readAt: new Date() },
    });
    ok(res, { updated: r.count }, { message: 'All notifications marked as read' });
  })
);
