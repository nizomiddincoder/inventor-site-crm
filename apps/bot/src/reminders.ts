import { calendarDay, zonedInstant } from '@edu-crm/shared';
import { prisma, logger } from './db';
import { esc } from './menu';
import { broadcast, type SendHtml } from './notify';

/**
 * Lesson reminders from the group schedule (Lesson rows of today, org timezone):
 *  - morning: at REMINDER_MORNING_TIME on the lesson day;
 *  - before:  REMINDER_BEFORE_MINUTES (60) before the start.
 * Recipients: students with an ACTIVE enrollment in the group who linked the
 * bot, and the group's current mentor. Each reminder is sent once per lesson
 * (Lesson.morningReminderSentAt / hourReminderSentAt, claimed atomically).
 * If the morning time falls inside the "before" window, only the "before"
 * reminder is sent. Cancelled/completed lessons and past starts are skipped.
 */
export interface ReminderOptions {
  morningTime: string; // "HH:mm"
  beforeMinutes: number;
  now?: Date;
}

export interface ReminderResult {
  morning: number;
  before: number;
  messages: number;
}

async function recipients(lesson: { groupId: string; organizationId: string; teacherId: string | null }) {
  const [students, mentors] = await Promise.all([
    prisma.telegramAccount.findMany({
      where: {
        organizationId: lesson.organizationId,
        role: 'STUDENT',
        student: {
          enrollments: { some: { groupId: lesson.groupId, status: 'ACTIVE' } },
        },
      },
      select: { chatId: true },
    }),
    lesson.teacherId
      ? prisma.telegramAccount.findMany({
          where: { organizationId: lesson.organizationId, role: 'MENTOR', teacherId: lesson.teacherId },
          select: { chatId: true },
        })
      : Promise.resolve([]),
  ]);
  return {
    students: [...new Set(students.map((s) => s.chatId.toString()))],
    mentors: [...new Set(mentors.map((m) => m.chatId.toString()))],
  };
}

export async function runReminders(
  org: { id: string; timezone: string },
  send: SendHtml,
  opts: ReminderOptions
): Promise<ReminderResult> {
  const now = opts.now ?? new Date();
  const today = calendarDay(org.timezone, 0, now);
  const result: ReminderResult = { morning: 0, before: 0, messages: 0 };

  const lessons = await prisma.lesson.findMany({
    where: {
      organizationId: org.id,
      date: today,
      status: 'PLANNED',
      OR: [{ morningReminderSentAt: null }, { hourReminderSentAt: null }],
      group: { deletedAt: null, status: { in: ['RECRUITING', 'ACTIVE'] } },
    },
    include: {
      group: {
        select: {
          name: true,
          teacherId: true,
          course: { select: { name: true } },
          _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
        },
      },
      room: { select: { name: true } },
    },
    orderBy: { startTime: 'asc' },
  });

  for (const lesson of lessons) {
    const startAt = zonedInstant(lesson.date, lesson.startTime, org.timezone);
    if (now >= startAt) continue;
    const minutesToStart = (startAt.getTime() - now.getTime()) / 60_000;
    const morningAt = zonedInstant(lesson.date, opts.morningTime, org.timezone);

    let kind: 'morning' | 'before' | null = null;
    if (minutesToStart <= opts.beforeMinutes && !lesson.hourReminderSentAt) {
      const claimed = await prisma.lesson.updateMany({
        where: { id: lesson.id, hourReminderSentAt: null },
        // The "before" reminder makes a pending morning one redundant.
        data: { hourReminderSentAt: now, morningReminderSentAt: lesson.morningReminderSentAt ?? now },
      });
      if (claimed.count === 1) kind = 'before';
    } else if (now >= morningAt && !lesson.morningReminderSentAt && minutesToStart > opts.beforeMinutes) {
      const claimed = await prisma.lesson.updateMany({
        where: { id: lesson.id, morningReminderSentAt: null },
        data: { morningReminderSentAt: now },
      });
      if (claimed.count === 1) kind = 'morning';
    }
    if (!kind) continue;

    const { students, mentors } = await recipients({
      groupId: lesson.groupId,
      organizationId: lesson.organizationId,
      teacherId: lesson.group.teacherId,
    });
    const time = `${lesson.startTime}–${lesson.endTime}`;
    const room = lesson.room?.name ? `\n🚪 Xona: ${esc(lesson.room.name)}` : '';
    const topic = lesson.topic ? `\n📌 Mavzu: ${esc(lesson.topic)}` : '';
    const what = `<b>${esc(lesson.group.name)}</b> (${esc(lesson.group.course.name)})`;
    const lead =
      kind === 'morning'
        ? '☀️ <b>Bugun darsingiz bor!</b>'
        : `⏰ <b>${Math.round(minutesToStart)} daqiqadan so'ng dars boshlanadi</b>`;

    const studentText = `${lead}\n📘 ${what}\n🕘 ${time}${room}${topic}`;
    const mentorText =
      `${lead}\n👥 ${what} — ${lesson.group._count.enrollments} ta o'quvchi\n🕘 ${time}${room}${topic}` +
      "\nDavomat: «📝 Davomat» tugmasi yoki 📷 QR kod.";

    result.messages += await broadcast(send, students, studentText);
    result.messages += await broadcast(send, mentors, mentorText);
    result[kind]++;
    logger.info({ lessonId: lesson.id, kind, students: students.length, mentors: mentors.length }, 'lesson reminder sent');
  }
  return result;
}
