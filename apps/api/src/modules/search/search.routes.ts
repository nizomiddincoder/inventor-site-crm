import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, resolveOrganizationId } from '../../lib/response';
import { BadRequestError } from '../../lib/errors';
import { hasPermission } from '../../types';
import { isTeacher, teacherGroupWhere } from '../../lib/teacher-scope';
import { ownLeadsAnd } from '../../lib/lead-scope';

// Mounted after `authenticate` (routes.ts). Each section is returned only to
// roles that may read that entity — e.g. cashiers and teachers don't get leads.
export const searchRouter = Router();
searchRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) throw new BadRequestError('Query must be at least 2 characters');
    if (q.length > 100) throw new BadRequestError('Query is too long');
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const none = Promise.resolve([]);

    const studentTeacherScope = isTeacher(ctx)
      ? { enrollments: { some: { group: teacherGroupWhere(ctx) } } }
      : {};

    const [students, leads, courses, groups, teachers] = await Promise.all([
      hasPermission(ctx, 'students.read')
        ? prisma.student.findMany({
            where: {
              organizationId: orgId,
              deletedAt: null,
              ...studentTeacherScope,
              OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }],
            },
            select: { id: true, fullName: true, phone: true, status: true },
            take: 5,
          })
        : none,
      hasPermission(ctx, 'leads.read')
        ? prisma.lead.findMany({
            where: {
              organizationId: orgId,
              deletedAt: null,
              // Operators find only their own + unassigned leads (same rule as /api/leads).
              ...ownLeadsAnd(req),
              OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }],
            },
            select: { id: true, fullName: true, phone: true, status: true },
            take: 5,
          })
        : none,
      hasPermission(ctx, 'courses.read')
        ? prisma.course.findMany({
            where: { organizationId: orgId, deletedAt: null, name: { contains: q, mode: 'insensitive' } },
            select: { id: true, name: true, status: true },
            take: 5,
          })
        : none,
      hasPermission(ctx, 'groups.read')
        ? prisma.group.findMany({
            where: {
              organizationId: orgId,
              deletedAt: null,
              ...teacherGroupWhere(ctx),
              name: { contains: q, mode: 'insensitive' },
            },
            select: { id: true, name: true, status: true },
            take: 5,
          })
        : none,
      hasPermission(ctx, 'teachers.read')
        ? prisma.teacher.findMany({
            where: {
              organizationId: orgId,
              deletedAt: null,
              OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }],
            },
            select: { id: true, fullName: true, specialization: true, status: true },
            take: 5,
          })
        : none,
    ]);

    ok(res, { students, leads, courses, groups, teachers });
  })
);
