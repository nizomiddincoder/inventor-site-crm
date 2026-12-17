import { finishTrials } from '../../lib/trials';
import { orgBotToken, sendTelegramMessage, tgEscape } from '../../lib/telegram';
import { formatSlot } from '../../lib/lesson-notify';
import { assertBranchAccess } from '../../lib/branch';
import { logActivity } from '../../lib/audit';
﻿import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, resolveOrganizationId, requireOrgId, optionalDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, ForbiddenError, BadRequestError } from '../../lib/errors';
import { AttendanceStatus, percent } from '@edu-crm/shared';
import type { AuthContext } from '../../types';
import { isTeacher, ownsGroup, teacherGroupWhere } from '../../lib/teacher-scope';

export const attendanceRouter = Router();
attendanceRouter.use(requirePermission('attendance.read'));

async function assertLessonAccess(orgId: string | undefined, lessonId: string, ctx: AuthContext) {
  const lesson = await prisma.lesson.findFirst({
    where: { id: lessonId, organizationId: orgId },
    include: { group: { select: { id: true, name: true, teacherId: true } } },
  });
  if (!lesson) throw new NotFoundError('Lesson not found');
  if (!ownsGroup(ctx, lesson.group.teacherId)) {
    throw new ForbiddenError('You can only manage attendance for your own groups');
  }
  return lesson;
}

// GET /api/attendance/lesson/:lessonId — roster for marking
attendanceRouter.get(
  '/lesson/:lessonId',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const lesson = await assertLessonAccess(orgId, req.params.lessonId, ctx);

    const [enrollments, existing] = await Promise.all([
      prisma.enrollment.findMany({
        where: { groupId: lesson.group.id, status: 'ACTIVE' },
        include: { student: { select: { id: true, fullName: true, avatarUrl: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.attendance.findMany({ where: { lessonId: lesson.id } }),
    ]);

    const attendanceByStudent = new Map(existing.map((a) => [a.studentId, a]));
    const roster = enrollments.map((e) => {
      const a = attendanceByStudent.get(e.studentId);
      return {
        enrollmentId: e.id,
        student: e.student,
        status: a?.status ?? null,
        note: a?.note ?? null,
      };
    });
    ok(res, {
      lesson: {
        id: lesson.id,
        date: lesson.date,
        startTime: lesson.startTime,
        endTime: lesson.endTime,
        status: lesson.status,
        topic: lesson.topic,
        group: { id: lesson.group.id, name: lesson.group.name },
      },
      roster,
      stats: {
        total: roster.length,
        marked: existing.length,
        present: existing.filter((a) => a.status === 'PRESENT').length,
        absent: existing.filter((a) => a.status === 'ABSENT').length,
        late: existing.filter((a) => a.status === 'LATE').length,
        excused: existing.filter((a) => a.status === 'EXCUSED').length,
      },
    });
  })
);

// PUT /api/attendance/lesson/:lessonId — save marked roster
attendanceRouter.put(
  '/lesson/:lessonId',
  requirePermission('attendance.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const lesson = await assertLessonAccess(orgId, req.params.lessonId, ctx);
    const input = z
      .object({
        records: z
          .array(
            z.object({
              enrollmentId: z.string().cuid(),
              status: z.nativeEnum(AttendanceStatus),
              note: z.string().max(300).optional().nullable(),
            })
          )
          .min(1)
          .max(100),
        markCompleted: z.boolean().optional().default(true),
      })
      .parse(req.body);

    const validEnrollments = await prisma.enrollment.findMany({
      where: { id: { in: input.records.map((r) => r.enrollmentId) }, groupId: lesson.group.id, organizationId: lesson.organizationId },
      select: { id: true, studentId: true },
    });
    const validMap = new Map(validEnrollments.map((e) => [e.id, e.studentId]));

    await prisma.$transaction([
      ...input.records
        .filter((r) => validMap.has(r.enrollmentId))
        .map((r) =>
          prisma.attendance.upsert({
            where: { lessonId_studentId: { lessonId: lesson.id, studentId: validMap.get(r.enrollmentId)! } },
            create: {
              organizationId: lesson.organizationId,
              lessonId: lesson.id,
              enrollmentId: r.enrollmentId,
              studentId: validMap.get(r.enrollmentId)!,
              status: r.status,
              note: r.note || null,
            },
            update: { status: r.status, note: r.note || null },
          })
        ),
      ...(input.markCompleted ? [prisma.lesson.update({ where: { id: lesson.id }, data: { status: 'COMPLETED' } })] : []),
    ]);

    // the third lesson of a collecting group ends its trial
    await finishTrials({ groupId: lesson.groupId });
    const saved = await prisma.attendance.findMany({ where: { lessonId: lesson.id } });
    ok(
      res,
      {
        marked: saved.length,
        stats: {
          present: saved.filter((a) => a.status === 'PRESENT').length,
          absent: saved.filter((a) => a.status === 'ABSENT').length,
          late: saved.filter((a) => a.status === 'LATE').length,
          excused: saved.filter((a) => a.status === 'EXCUSED').length,
        },
      },
      { message: 'Attendance saved' }
    );
  })
);

// GET /api/attendance/stats?groupId&from&to
attendanceRouter.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const from = optionalDate(req.query.from) ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = optionalDate(req.query.to) ?? new Date();

    const where: Record<string, unknown> = {
      organizationId: orgId,
      lesson: { date: { gte: from, lte: to } },
    };
    if (ctx.role === 'TEACHER') {
      if (!ctx.teacherId) return ok(res, { overall: 0, byGroup: [] });
      where.lesson = { ...where.lesson as object, teacherId: ctx.teacherId };
    }
    if (typeof req.query.groupId === 'string' && req.query.groupId) {
      where.lesson = { ...(where.lesson as object), groupId: req.query.groupId };
    }

    const [byStatus, groupRows] = await Promise.all([
      prisma.attendance.groupBy({ by: ['status'], where, _count: { _all: true } }),
      prisma.attendance.findMany({
        where,
        select: {
          status: true,
          lesson: { select: { group: { select: { id: true, name: true } } } },
        },
      }),
    ]);

    const total = byStatus.reduce((s, a) => s + a._count._all, 0);
    const present = byStatus.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').reduce((s, a) => s + a._count._all, 0);
    const groupMap = new Map<string, { name: string; total: number; present: number }>();
    for (const row of groupRows) {
      const g = row.lesson.group;
      if (!g) continue;
      const entry = groupMap.get(g.id) ?? { name: g.name, total: 0, present: 0 };
      entry.total++;
      if (row.status === 'PRESENT' || row.status === 'LATE') entry.present++;
      groupMap.set(g.id, entry);
    }

    ok(res, {
      overall: percent(present, total),
      total,
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      byGroup: [...groupMap.entries()]
        .map(([id, g]) => ({ id, ...g, percentage: percent(g.present, g.total) }))
        .sort((a, b) => b.percentage - a.percentage),
    });
  })
);

// GET /api/attendance/student/:studentId — per-student history
attendanceRouter.get(
  '/student/:studentId',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const records = await prisma.attendance.findMany({
      // Teachers only see this student's attendance in their own groups.
      where: {
        organizationId: orgId,
        studentId: req.params.studentId,
        ...(isTeacher(ctx) ? { lesson: { group: teacherGroupWhere(ctx) } } : {}),
      },
      include: {
        lesson: { select: { id: true, date: true, startTime: true, group: { select: { name: true } } } },
      },
      orderBy: { lesson: { date: 'desc' } },
      take: 50,
    });
    const total = records.length;
    const present = records.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
    ok(res, { records, percentage: percent(present, total) });
  })
);

/** One reminder per lesson in this time, so that a teacher is not flooded. */
const REMIND_AGAIN_MS = 30 * 60 * 1000;

// POST /api/attendance/lesson/:lessonId/remind — the bot asks the teacher to mark the attendance.
attendanceRouter.post(
  '/lesson/:lessonId/remind',
  // asking the teacher to mark is the office's job; it does not mark anything itself
  requirePermission('schedule.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const lesson = await prisma.lesson.findFirst({
      where: { id: req.params.lessonId, organizationId: orgId },
      select: {
        id: true, date: true, startTime: true, endTime: true, teacherId: true,
        group: { select: { name: true, branchId: true, teacherId: true } },
        _count: { select: { attendances: true } },
      },
    });
    if (!lesson) throw new NotFoundError('Lesson not found');
    assertBranchAccess(req, lesson.group.branchId);
    if (lesson._count.attendances) throw new BadRequestError('The attendance of this lesson is already marked');

    const teacherId = lesson.teacherId ?? lesson.group.teacherId;
    if (!teacherId) throw new BadRequestError('This lesson has no teacher');
    if (!(await orgBotToken(orgId))) throw new BadRequestError('The Telegram bot is not connected');
    const teacher = await prisma.teacher.findFirst({ where: { id: teacherId, organizationId: orgId }, select: { userId: true, fullName: true } });
    const accounts = await prisma.telegramAccount.findMany({
      where: { organizationId: orgId, OR: [{ role: 'MENTOR', teacherId }, ...(teacher?.userId ? [{ userId: teacher.userId }] : [])] },
      select: { chatId: true },
    });
    const chats = [...new Set(accounts.map((a) => a.chatId.toString()))];
    if (!chats.length) throw new BadRequestError('The teacher has not connected the Telegram bot');

    const recent = await prisma.activityLog.findFirst({
      where: { organizationId: orgId, action: 'attendance.reminded', entityId: lesson.id, createdAt: { gte: new Date(Date.now() - REMIND_AGAIN_MS) } },
      select: { id: true },
    });
    if (recent) throw new BadRequestError('A reminder was already sent a short while ago');

    const text = [
      '⏰ <b>Davomad belgilanmagan</b>',
      `<b>${tgEscape(lesson.group.name)}</b>`,
      formatSlot(lesson),
      'Iltimos, davomadni belgilab qo‘ying.',
    ].join('\n');
    const results = await Promise.all(chats.map((chat) => sendTelegramMessage(orgId, chat, text)));
    const sent = results.filter(Boolean).length;
    if (!sent) throw new BadRequestError('Telegram did not accept the message');

    await logActivity(req.user!, { action: 'attendance.reminded', entityType: 'Lesson', entityId: lesson.id, meta: { teacherId } }, req.ip ?? undefined);
    ok(res, { sent }, { message: 'Reminder sent to the teacher' });
  })
);
