import { activateTrials, announceGroupStatus, heldLessons } from '../../lib/trials';
import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId, parseDate, optionalDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, BadRequestError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { notifyNewGroup } from '../../lib/notifications';
import { sendCsv } from '../../lib/csv';
import { addBranchFilter, assertBranch, assertBranchAccess, branchForCreate } from '../../lib/branch';
import { assertNoCollision, generateLessonsForGroup } from '../../lib/lessons';
import { orgToday } from '../../lib/org-time';
import { ownsGroup, teacherGroupWhere } from '../../lib/teacher-scope';
import { GROUP_COLORS, GroupStatus, HEX_COLOR_RE, isValidTimeString, timeToMinutes } from '@edu-crm/shared';

export const groupsRouter = Router();
groupsRouter.use(requirePermission('groups.read'));

const daysSchema = z
  .array(z.number().int().min(0).max(6))
  .min(1, 'Select at least one day')
  .max(7)
  .refine((days) => new Set(days).size === days.length, 'Duplicate days');

const timeSchema = z.string().refine(isValidTimeString, 'Use 24-hour HH:mm format');

const groupBaseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  color: z.string().regex(HEX_COLOR_RE, 'Colour must be #rrggbb').optional().nullable(),
  courseId: z.string().cuid(),
  teacherId: z.string().cuid().optional().nullable(),
  roomId: z.string().cuid().optional().nullable(),
  startDate: z.string().datetime(),
  endDate: z.string().datetime().optional().nullable(),
  days: daysSchema,
  startTime: timeSchema,
  endTime: timeSchema,
  maxStudents: z.coerce.number().int().positive().optional().nullable(),
  status: z.nativeEnum(GroupStatus).optional(),
  branchId: z.string().trim().max(40).optional().nullable(),
});

const groupSchema = groupBaseSchema.refine(
  (g) => timeToMinutes(g.endTime) > timeToMinutes(g.startTime),
  { message: 'End time must be after start time', path: ['endTime'] }
);

const groupUpdateSchema = groupBaseSchema.partial();

function buildWhere(query: Record<string, unknown>, organizationId: string | undefined, req?: import('express').Request) {
  const where: Record<string, unknown> = { organizationId, deletedAt: null };
  if (req) addBranchFilter(where, req);
  if (typeof query.status === 'string' && query.status) {
    const statuses = query.status.split(',').map((s) => s.trim()).filter(Boolean);
    where.status = statuses.length > 1 ? { in: statuses } : statuses[0];
  }
  if (typeof query.courseId === 'string' && query.courseId) where.courseId = query.courseId;
  if (typeof query.teacherId === 'string' && query.teacherId) where.teacherId = query.teacherId;
  if (typeof query.q === 'string' && query.q.trim()) {
    where.name = { contains: query.q.trim(), mode: 'insensitive' };
  }
  return where;
}

const groupInclude = {
  branch: { select: { id: true, name: true } },
  course: { select: { id: true, name: true } },
  teacher: { select: { id: true, fullName: true } },
  room: { select: { id: true, name: true } },
  _count: { select: { enrollments: { where: { status: 'ACTIVE' as const } } } },
} satisfies Prisma.GroupInclude;

groupsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = buildWhere(req.query, orgId, req);

    // Teachers only see their own groups
    if (req.user!.role === 'TEACHER') {
      if (!req.user!.teacherId) return ok(res, [], { meta: toMeta(0, page, limit) });
      where.teacherId = req.user!.teacherId;
    }

    const [total, groups] = await Promise.all([
      prisma.group.count({ where }),
      prisma.group.findMany({ where, include: groupInclude, orderBy: { createdAt: 'desc' }, skip, take }),
    ]);
    ok(
      res,
      groups.map((g) => ({ ...g, studentsCount: g._count.enrollments, _count: undefined })),
      { meta: toMeta(total, page, limit) }
    );
  })
);

groupsRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const groups = await prisma.group.findMany({
      where: { ...buildWhere(req.query, orgId, req), ...teacherGroupWhere(req.user!) },
      include: groupInclude,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    sendCsv(res, 'groups', ['Name', 'Course', 'Teacher', 'Days', 'Time', 'Students', 'Status'], groups.map((g) => [
      g.name, g.course?.name, g.teacher?.fullName, g.days.join('/'), `${g.startTime}-${g.endTime}`,
      g._count.enrollments, g.status,
    ]));
  })
);

groupsRouter.post(
  '/',
  requirePermission('groups.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = groupSchema.parse(req.body);

    const course = await prisma.course.findFirst({ where: { id: input.courseId, organizationId: orgId, deletedAt: null } });
    if (!course) throw new NotFoundError('Course not found');
    if (input.teacherId) {
      const teacher = await prisma.teacher.findFirst({ where: { id: input.teacherId, organizationId: orgId, deletedAt: null } });
      if (!teacher) throw new NotFoundError('Teacher not found');
    }
    if (input.roomId) {
      const room = await prisma.room.findFirst({ where: { id: input.roomId, organizationId: orgId } });
      if (!room) throw new NotFoundError('Room not found');
    }

    const branchId = branchForCreate(req, input.branchId);
    await assertBranch(orgId, branchId, req);
    // No colour picked → next palette colour, so neighbouring groups differ.
    const color = input.color || GROUP_COLORS[(await prisma.group.count({ where: { organizationId: orgId } })) % GROUP_COLORS.length];
    const group = await prisma.group.create({
      data: {
        organizationId: orgId,
        branchId,
        name: input.name,
        color,
        courseId: input.courseId,
        teacherId: input.teacherId || null,
        roomId: input.roomId || null,
        startDate: parseDate(input.startDate),
        endDate: input.endDate ? parseDate(input.endDate) : null,
        days: input.days,
        startTime: input.startTime,
        endTime: input.endTime,
        maxStudents: input.maxStudents ?? null,
        status: input.status,
      },
      include: groupInclude,
    });
    await logActivity(req.user!, { action: 'group.created', entityType: 'Group', entityId: group.id }, req.ip ?? undefined);
    await notifyNewGroup(orgId, group.name, group.id);
    created(res, { ...group, studentsCount: group._count.enrollments, _count: undefined }, 'Group created');
  })
);

async function getOrgGroup(orgId: string | undefined, id: string) {
  const group = await prisma.group.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
  if (!group) throw new NotFoundError('Group not found');
  return group;
}

groupsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgGroup(orgId, req.params.id);
    assertBranchAccess(req, existing.branchId);
    if (!ownsGroup(ctx, existing.teacherId)) {
      throw new NotFoundError('Group not found');
    }

    const [group, enrollments, upcomingLessons, attendanceAgg] = await Promise.all([
      prisma.group.findUnique({ where: { id: existing.id }, include: groupInclude }),
      prisma.enrollment.findMany({
        where: { groupId: existing.id, status: { in: ['ACTIVE', 'FROZEN'] } },
        include: { student: { select: { id: true, fullName: true, phone: true, status: true, avatarUrl: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.lesson.findMany({
        where: { groupId: existing.id, date: { gte: await orgToday(existing.organizationId) } },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        take: 10,
      }),
      prisma.attendance.groupBy({
        by: ['status'],
        where: { organizationId: orgId, lesson: { groupId: existing.id } },
        _count: { _all: true },
      }),
    ]);

    const attTotal = attendanceAgg.reduce((s, a) => s + a._count._all, 0);
    const attPresent = attendanceAgg
      .filter((a) => a.status === 'PRESENT' || a.status === 'LATE')
      .reduce((s, a) => s + a._count._all, 0);

    const paidAgg = await prisma.payment.aggregate({
      where: { organizationId: orgId, deletedAt: null, enrollment: { groupId: existing.id } },
      _sum: { amount: true },
    });
    const finalPriceAgg = await prisma.enrollment.aggregate({
      where: { groupId: existing.id, status: { in: ['ACTIVE', 'COMPLETED'] } },
      _sum: { finalPrice: true, paidAmount: true },
    });

    ok(res, {
      ...group,
      studentsCount: group!._count.enrollments,
      _count: undefined,
      enrollments,
      // how many of the trial lessons a group being collected has held
      trialHeld: existing.status === 'RECRUITING' ? await heldLessons(existing) : null,
      upcomingLessons,
      stats: {
        attendancePercentage: attTotal === 0 ? 0 : Math.round((attPresent / attTotal) * 100),
        revenue: Number(paidAgg._sum.amount ?? 0),
        totalPrice: Number(finalPriceAgg._sum.finalPrice ?? 0),
        totalPaid: Number(finalPriceAgg._sum.paidAmount ?? 0),
        debt: Math.max(0, Number(finalPriceAgg._sum.finalPrice ?? 0) - Number(finalPriceAgg._sum.paidAmount ?? 0)),
      },
    });
  })
);

groupsRouter.patch(
  '/:id',
  requirePermission('groups.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgGroup(orgId, req.params.id);
    assertBranchAccess(req, existing.branchId);
    const input = groupUpdateSchema.parse(req.body);
    const startTime = input.startTime ?? existing.startTime;
    const endTime = input.endTime ?? existing.endTime;
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      throw new BadRequestError('End time must be after start time');
    }
    // Referenced rows must belong to the group's own organization (same checks as POST).
    const groupOrgId = existing.organizationId;
    if (input.courseId) {
      const course = await prisma.course.findFirst({ where: { id: input.courseId, organizationId: groupOrgId, deletedAt: null } });
      if (!course) throw new NotFoundError('Course not found');
    }
    if (input.teacherId) {
      const teacher = await prisma.teacher.findFirst({ where: { id: input.teacherId, organizationId: groupOrgId, deletedAt: null } });
      if (!teacher) throw new NotFoundError('Teacher not found');
    }
    if (input.roomId) {
      const room = await prisma.room.findFirst({ where: { id: input.roomId, organizationId: groupOrgId } });
      if (!room) throw new NotFoundError('Room not found');
    }
    if (input.branchId) await assertBranch(groupOrgId, input.branchId, req);
    const group = await prisma.group.update({
      where: { id: existing.id },
      data: {
        branchId: input.branchId === undefined ? undefined : input.branchId || null,
        name: input.name,
        color: input.color === undefined ? undefined : input.color || null,
        courseId: input.courseId,
        teacherId: input.teacherId === undefined ? undefined : input.teacherId || null,
        roomId: input.roomId === undefined ? undefined : input.roomId || null,
        startDate: input.startDate ? parseDate(input.startDate) : undefined,
        endDate: input.endDate === undefined ? undefined : input.endDate ? parseDate(input.endDate) : null,
        days: input.days,
        startTime: input.startTime,
        endTime: input.endTime,
        maxStudents: input.maxStudents === undefined ? undefined : input.maxStudents ?? null,
        status: input.status,
      },
      include: groupInclude,
    });
    // a change of status is news for the teacher and the students
    if (input.status && input.status !== existing.status && input.status !== 'RECRUITING') {
      if (input.status === 'ACTIVE') await activateTrials(group.id);
      announceGroupStatus(group.id, input.status);
    }
    await logActivity(req.user!, { action: 'group.updated', entityType: 'Group', entityId: group.id }, req.ip ?? undefined);
    ok(res, { ...group, studentsCount: group._count.enrollments, _count: undefined }, { message: 'Group updated' });
  })
);

groupsRouter.delete(
  '/:id',
  requirePermission('groups.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgGroup(orgId, req.params.id);
    await prisma.group.update({ where: { id: existing.id }, data: { deletedAt: new Date(), status: 'CANCELLED' } });
    await logActivity(req.user!, { action: 'group.deleted', entityType: 'Group', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Group deleted' });
  })
);

// POST /api/groups/:id/generate-lessons — expand weekly template into lessons
groupsRouter.post(
  '/:id/generate-lessons',
  requirePermission('schedule.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const group = await getOrgGroup(orgId, req.params.id);
    const input = z.object({ weeks: z.coerce.number().int().min(1).max(12).default(4) }).parse(req.body);
    const result = await generateLessonsForGroup(
      {
        id: group.id,
        organizationId: group.organizationId,
        teacherId: group.teacherId,
        roomId: group.roomId,
        days: group.days,
        startTime: group.startTime,
        endTime: group.endTime,
        startDate: group.startDate,
      },
      input.weeks
    );
    await logActivity(req.user!, { action: 'group.lessons_generated', entityType: 'Group', entityId: group.id, meta: result });
    ok(res, result, { message: `Generated ${result.created} lessons (${result.skipped} skipped)` });
  })
);
