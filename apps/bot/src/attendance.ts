import type { AttendanceStatus } from '@prisma/client';
import { calendarDay } from '@edu-crm/shared';
import { prisma, logger } from './db';
import { verifyQrToken } from './qr';

/**
 * Attendance written by the bot goes into the SAME `Attendance` table the CRM
 * uses (apps/api attendance.routes.ts), so it shows up on the platform's
 * Attendance page, student profile, group stats and reports immediately.
 * Rules mirror the API: one row per (lesson, student), only ACTIVE
 * enrollments of the lesson's group.
 */

/** Shown under the student's name on the CRM Attendance page. */
export const QR_NOTE = 'QR orqali';

export async function lessonForMentor(organizationId: string, teacherId: string, lessonId: string) {
  return prisma.lesson.findFirst({
    where: {
      id: lessonId,
      organizationId,
      status: { not: 'CANCELLED' },
      // Current group teacher (Lesson.teacherId can be stale after a reassignment).
      group: { teacherId, deletedAt: null },
    },
    include: { group: { select: { id: true, name: true } } },
  });
}

/** Lessons a mentor can mark from the bot: today (org timezone), not cancelled. */
export async function mentorLessonsToday(organizationId: string, teacherId: string, timeZone: string) {
  return prisma.lesson.findMany({
    where: {
      organizationId,
      date: calendarDay(timeZone),
      status: { not: 'CANCELLED' },
      group: { teacherId, deletedAt: null },
    },
    include: { group: { select: { name: true } }, _count: { select: { attendances: true } } },
    orderBy: { startTime: 'asc' },
  });
}

export interface RosterRow {
  enrollmentId: string;
  studentId: string;
  fullName: string;
  status: AttendanceStatus | null;
  note: string | null;
}

export async function rosterFor(lesson: { id: string; groupId: string; organizationId: string }): Promise<RosterRow[]> {
  const [enrollments, marks] = await Promise.all([
    prisma.enrollment.findMany({
      where: { organizationId: lesson.organizationId, groupId: lesson.groupId, status: 'ACTIVE' },
      include: { student: { select: { id: true, fullName: true } } },
      orderBy: { student: { fullName: 'asc' } },
    }),
    prisma.attendance.findMany({ where: { lessonId: lesson.id } }),
  ]);
  const byStudent = new Map(marks.map((a) => [a.studentId, a]));
  return enrollments.map((e) => ({
    enrollmentId: e.id,
    studentId: e.studentId,
    fullName: e.student.fullName,
    status: byStudent.get(e.studentId)?.status ?? null,
    note: byStudent.get(e.studentId)?.note ?? null,
  }));
}

async function audit(organizationId: string, actorUserId: string | null, action: string, lessonId: string, meta: object) {
  await prisma.activityLog
    .create({ data: { organizationId, userId: actorUserId, action, entityType: 'Lesson', entityId: lessonId, meta } })
    .catch((err) => logger.error({ err }, 'attendance audit failed'));
}

/** Mentor marks one student. Returns false if the enrollment is not an ACTIVE member of the lesson's group. */
export async function markAttendance(input: {
  lesson: { id: string; groupId: string; organizationId: string };
  enrollmentId: string;
  status: AttendanceStatus;
  actorUserId: string | null;
}): Promise<boolean> {
  const { lesson } = input;
  const enrollment = await prisma.enrollment.findFirst({
    where: { id: input.enrollmentId, groupId: lesson.groupId, organizationId: lesson.organizationId, status: 'ACTIVE' },
    select: { id: true, studentId: true },
  });
  if (!enrollment) return false;
  await prisma.attendance.upsert({
    where: { lessonId_studentId: { lessonId: lesson.id, studentId: enrollment.studentId } },
    create: {
      organizationId: lesson.organizationId,
      lessonId: lesson.id,
      enrollmentId: enrollment.id,
      studentId: enrollment.studentId,
      status: input.status,
    },
    update: { status: input.status, note: null },
  });
  await audit(lesson.organizationId, input.actorUserId, 'attendance.marked', lesson.id, {
    via: 'telegram-bot',
    studentId: enrollment.studentId,
    status: input.status,
  });
  return true;
}

/** "Hammasi keldi": every still-unmarked active student → PRESENT. Returns how many were marked. */
export async function markAllUnmarkedPresent(
  lesson: { id: string; groupId: string; organizationId: string },
  actorUserId: string | null
): Promise<number> {
  const roster = await rosterFor(lesson);
  const unmarked = roster.filter((r) => r.status === null);
  if (unmarked.length === 0) return 0;
  await prisma.attendance.createMany({
    data: unmarked.map((r) => ({
      organizationId: lesson.organizationId,
      lessonId: lesson.id,
      enrollmentId: r.enrollmentId,
      studentId: r.studentId,
      status: 'PRESENT' as const,
    })),
    skipDuplicates: true,
  });
  await audit(lesson.organizationId, actorUserId, 'attendance.marked', lesson.id, {
    via: 'telegram-bot',
    allPresent: unmarked.length,
  });
  return unmarked.length;
}

/** Same as the CRM's "save" with markCompleted: the lesson becomes COMPLETED. */
export async function completeLesson(lesson: { id: string; organizationId: string }, actorUserId: string | null) {
  await prisma.lesson.update({ where: { id: lesson.id }, data: { status: 'COMPLETED' } });
  await audit(lesson.organizationId, actorUserId, 'attendance.saved', lesson.id, { via: 'telegram-bot' });
}

export type QrMarkResult =
  | { ok: true; already: boolean; groupName: string; date: Date; startTime: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'lesson_not_found' | 'not_today' | 'not_in_group' };

/** Student scanned a lesson QR (deep link) → PRESENT. Never downgrades, never touches other groups. */
export async function markByQr(input: {
  key: Buffer;
  token: string;
  organizationId: string;
  studentId: string;
  timeZone: string;
  now?: Date;
}): Promise<QrMarkResult> {
  const now = input.now ?? new Date();
  const check = verifyQrToken(input.key, input.token, now);
  if (!check.ok) return { ok: false, reason: check.reason };

  const lesson = await prisma.lesson.findFirst({
    where: { id: check.lessonId, organizationId: input.organizationId, status: { not: 'CANCELLED' } },
    include: { group: { select: { name: true } } },
  });
  if (!lesson) return { ok: false, reason: 'lesson_not_found' };
  if (lesson.date.getTime() !== calendarDay(input.timeZone, 0, now).getTime()) return { ok: false, reason: 'not_today' };

  const enrollment = await prisma.enrollment.findFirst({
    where: {
      organizationId: input.organizationId,
      groupId: lesson.groupId,
      studentId: input.studentId,
      status: 'ACTIVE',
    },
    select: { id: true },
  });
  if (!enrollment) return { ok: false, reason: 'not_in_group' };

  const existing = await prisma.attendance.findUnique({
    where: { lessonId_studentId: { lessonId: lesson.id, studentId: input.studentId } },
  });
  const already = existing?.status === 'PRESENT' || existing?.status === 'LATE';
  if (!already) {
    await prisma.attendance.upsert({
      where: { lessonId_studentId: { lessonId: lesson.id, studentId: input.studentId } },
      create: {
        organizationId: input.organizationId,
        lessonId: lesson.id,
        enrollmentId: enrollment.id,
        studentId: input.studentId,
        status: 'PRESENT',
        note: QR_NOTE,
      },
      update: { status: 'PRESENT', note: QR_NOTE },
    });
    await audit(input.organizationId, null, 'attendance.marked', lesson.id, {
      via: 'qr',
      studentId: input.studentId,
      status: 'PRESENT',
    });
  }
  return { ok: true, already, groupName: lesson.group.name, date: lesson.date, startTime: lesson.startTime };
}
