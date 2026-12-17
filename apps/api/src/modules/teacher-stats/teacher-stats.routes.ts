import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError } from '../../lib/errors';
import { orgToday } from '../../lib/org-time';
import { parseMonth, teacherMonthStats } from '../../lib/teacher-stats';
import { hasPermission } from '../../types';

/**
 * Teacher salary + KPIs for a month (`?month=YYYY-MM`, default: current month in the org's timezone).
 *  - GET /me          — the signed-in teacher's own numbers (`teacher.self`), salary included;
 *  - GET /:teacherId  — any teacher of the org (`teachers.read`); salary only with `teachers.salary`.
 */
export const teacherStatsRouter = Router();

const teacherSelect = { id: true, organizationId: true, fullName: true, salaryType: true, salaryAmount: true } as const;

teacherStatsRouter.get(
  '/me',
  requirePermission('teacher.self'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const teacher = ctx.teacherId
      ? await prisma.teacher.findFirst({ where: { id: ctx.teacherId, organizationId: ctx.organizationId ?? undefined, deletedAt: null }, select: teacherSelect })
      : null;
    if (!teacher) throw new NotFoundError('Teacher profile not found');
    const month = parseMonth(req.query.month, await orgToday(teacher.organizationId));
    ok(res, await teacherMonthStats(teacher, month, true));
  })
);

teacherStatsRouter.get(
  '/:teacherId',
  requirePermission('teachers.read'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const teacher = await prisma.teacher.findFirst({
      where: { id: req.params.teacherId, organizationId: orgId, deletedAt: null },
      select: teacherSelect,
    });
    if (!teacher) throw new NotFoundError('Teacher not found');
    const month = parseMonth(req.query.month, await orgToday(teacher.organizationId));
    ok(res, await teacherMonthStats(teacher, month, hasPermission(ctx, 'teachers.salary')));
  })
);
