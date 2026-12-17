import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, resolveOrganizationId, requireOrgId, parseDate, optionalDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, ForbiddenError, BadRequestError } from '../../lib/errors';
import { assertNoCollision } from '../../lib/lessons';
import { LessonStatus, isValidTimeString, utcCalendarDay } from '@edu-crm/shared';
import { orgToday } from '../../lib/org-time';
import type { AuthContext } from '../../types';
import { ownsGroup } from '../../lib/teacher-scope';
import { branchVia } from '../../lib/branch';
import { logActivity } from '../../lib/audit';
import { notifyLessonChange } from '../../lib/lesson-notify';

export const scheduleRouter = Router();
scheduleRouter.use(requirePermission('schedule.read'));

const lessonCreateSchema = z.object({
  groupId: z.string().cuid(),
  date: z.string().datetime(),
  startTime: z.string().refine(isValidTimeString, 'Use 24-hour HH:mm format'),
  endTime: z.string().refine(isValidTimeString, 'Use 24-hour HH:mm format'),
  roomId: z.string().cuid().optional().nullable(),
  topic: z.string().max(300).optional().nullable(),
});

const lessonUpdateSchema = z.object({
  date: z.string().datetime().optional(),
  startTime: z.string().refine(isValidTimeString, 'Use 24-hour HH:mm format').optional(),
  endTime: z.string().refine(isValidTimeString, 'Use 24-hour HH:mm format').optional(),
  roomId: z.string().cuid().nullable().optional(),
  topic: z.string().max(300).nullable().optional(),
  status: z.nativeEnum(LessonStatus).optional(),
});

const lessonInclude = {
  group: {
    select: {
      id: true,
      name: true,
      color: true,
      courseId: true,
      teacherId: true,
      course: { select: { id: true, name: true } },
      teacher: { select: { id: true, fullName: true } },
    },
  },
  room: { select: { id: true, name: true } },
  _count: { select: { attendances: true } },
};

scheduleRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const from = optionalDate(req.query.from) ?? (await orgToday(orgId));
    const to = optionalDate(req.query.to) ?? new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000);
    if (to < from) throw new BadRequestError('to must be after from');

    const where: Record<string, unknown> = {
      organizationId: orgId,
      date: { gte: from, lt: new Date(to.getTime() + 24 * 60 * 60 * 1000) },
    };
    if (typeof req.query.groupId === 'string' && req.query.groupId) where.groupId = req.query.groupId;
    Object.assign(where, branchVia(req, 'group'));
    if (ctx.role === 'TEACHER') {
      if (!ctx.teacherId) return ok(res, []);
      where.teacherId = ctx.teacherId;
    } else if (typeof req.query.teacherId === 'string' && req.query.teacherId) {
      where.teacherId = req.query.teacherId;
    }

    const lessons = await prisma.lesson.findMany({
      where,
      include: lessonInclude,
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: 500,
    });
    ok(
      res,
      lessons.map((l) => ({ ...l, attendedCount: l._count.attendances, _count: undefined }))
    );
  })
);

scheduleRouter.post(
  '/lessons',
  requirePermission('schedule.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const input = lessonCreateSchema.parse(req.body);

    const group = await prisma.group.findFirst({
      where: { id: input.groupId, organizationId: orgId, deletedAt: null },
      include: { teacher: { select: { id: true, fullName: true } } },
    });
    if (!group) throw new NotFoundError('Group not found');

    const date = utcCalendarDay(parseDate(input.date));
    const teacherId = group.teacherId;
    const roomId = input.roomId === undefined ? group.roomId : input.roomId || null;
    if (input.roomId) await assertOrgRoom(group.organizationId, input.roomId);

    await assertNoCollision(orgId, {
      date,
      startTime: input.startTime,
      endTime: input.endTime,
      teacherId,
      roomId,
      groupId: group.id,
    });

    const lesson = await prisma.lesson.create({
      data: {
        organizationId: group.organizationId,
        groupId: group.id,
        teacherId,
        roomId,
        date,
        startTime: input.startTime,
        endTime: input.endTime,
        topic: input.topic || null,
      },
      include: lessonInclude,
    });
    created(res, lesson, 'Lesson created');
  })
);

async function assertOrgRoom(organizationId: string, roomId: string) {
  const room = await prisma.room.findFirst({ where: { id: roomId, organizationId }, select: { id: true } });
  if (!room) throw new NotFoundError('Room not found');
}

async function getOrgLesson(orgId: string | undefined, id: string, ctx: AuthContext) {
  const lesson = await prisma.lesson.findFirst({
    where: { id, organizationId: orgId },
    include: { group: { select: { teacherId: true } } },
  });
  if (!lesson) throw new NotFoundError('Lesson not found');
  if (!ownsGroup(ctx, lesson.group.teacherId)) {
    throw new ForbiddenError('You can only manage lessons of your own groups');
  }
  return lesson;
}

scheduleRouter.patch(
  '/lessons/:id',
  requirePermission('schedule.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgLesson(orgId, req.params.id, ctx);
    const input = lessonUpdateSchema.parse(req.body);

    const date = input.date ? utcCalendarDay(parseDate(input.date)) : existing.date;
    const startTime = input.startTime ?? existing.startTime;
    const endTime = input.endTime ?? existing.endTime;
    const roomId = input.roomId === undefined ? existing.roomId : input.roomId || null;
    if (input.roomId) await assertOrgRoom(existing.organizationId, input.roomId);

    await assertNoCollision(
      orgId,
      { date, startTime, endTime, teacherId: existing.teacherId, roomId, groupId: existing.groupId },
      existing.id
    );

    const moved = date.getTime() !== existing.date.getTime() || startTime !== existing.startTime;
    const lesson = await prisma.lesson.update({
      where: { id: existing.id },
      data: {
        date,
        startTime,
        endTime,
        roomId,
        topic: input.topic === undefined ? undefined : input.topic || null,
        status: input.status,
        // A rescheduled lesson gets its bot reminders again for the new time.
        ...(moved ? { morningReminderSentAt: null, hourReminderSentAt: null } : {}),
      },
      include: lessonInclude,
    });
    if (moved) {
      await logActivity(
        ctx,
        {
          action: 'lesson.moved',
          entityType: 'Lesson',
          entityId: lesson.id,
          meta: {
            from: { date: existing.date.toISOString().slice(0, 10), startTime: existing.startTime, endTime: existing.endTime },
            to: { date: date.toISOString().slice(0, 10), startTime, endTime },
          },
        },
        req.ip ?? undefined
      );
    }
    // Students and the group's teacher hear about it in the bot.
    const before = { date: existing.date, startTime: existing.startTime, endTime: existing.endTime };
    if (input.status === 'CANCELLED' && existing.status !== 'CANCELLED') {
      notifyLessonChange(existing, { kind: 'cancelled', before });
    } else if (lesson.status !== 'CANCELLED' && (moved || endTime !== existing.endTime)) {
      notifyLessonChange(existing, { kind: 'moved', before, after: { date, startTime, endTime } }, lesson.room?.name ?? null);
    }
    ok(res, lesson, { message: 'Lesson updated' });
  })
);

scheduleRouter.delete(
  '/lessons/:id',
  requirePermission('schedule.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgLesson(orgId, req.params.id, ctx);
    await prisma.lesson.delete({ where: { id: existing.id } });
    if (existing.status === 'PLANNED') {
      notifyLessonChange(existing, { kind: 'deleted', before: { date: existing.date, startTime: existing.startTime, endTime: existing.endTime } });
    }
    ok(res, { deleted: true }, { message: 'Lesson deleted' });
  })
);

// GET /api/schedule/lessons/:id — lesson detail with roster
scheduleRouter.get(
  '/lessons/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgLesson(orgId, req.params.id, ctx);
    const lesson = await prisma.lesson.findUnique({
      where: { id: existing.id },
      include: {
        group: {
          include: {
            course: { select: { id: true, name: true } },
            teacher: { select: { id: true, fullName: true } },
            room: { select: { id: true, name: true } },
          },
        },
        attendances: {
          include: { student: { select: { id: true, fullName: true, avatarUrl: true } } },
        },
      },
    });
    ok(res, lesson);
  })
);
