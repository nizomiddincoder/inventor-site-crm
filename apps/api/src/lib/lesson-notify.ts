import { logger } from './logger';
import { prisma } from './prisma';
import { orgToday } from './org-time';
import { orgBotToken, sendTelegramMessage, tgEscape } from './telegram';

/**
 * Tells a group's students and its current teacher (through the Telegram bot)
 * that a lesson was moved, cancelled or removed from the schedule.
 * Recipients: STUDENT bot accounts with an ACTIVE enrollment in the group and
 * the MENTOR bot account of `group.teacherId`. Fire-and-forget: never throws.
 */

export interface LessonSlot {
  date: Date; // @db.Date (UTC midnight)
  startTime: string;
  endTime: string;
}

export type LessonChange =
  | { kind: 'moved'; before: LessonSlot; after: LessonSlot }
  | { kind: 'cancelled' | 'deleted'; before: LessonSlot };

const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];

export function formatSlot(s: LessonSlot): string {
  const d = s.date;
  const day = `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
  return `${day} (${WEEKDAYS[d.getUTCDay()]}) ${s.startTime}–${s.endTime}`;
}

export function lessonChangeText(groupName: string, change: LessonChange, roomName?: string | null): string {
  const group = `<b>${tgEscape(groupName)}</b>`;
  if (change.kind === 'moved') {
    return [
      '📅 <b>Dars vaqti o‘zgardi</b>',
      group,
      `Oldin: <s>${formatSlot(change.before)}</s>`,
      `Endi: <b>${formatSlot(change.after)}</b>`,
      ...(roomName ? [`Xona: ${tgEscape(roomName)}`] : []),
    ].join('\n');
  }
  return ['❌ <b>Dars bekor qilindi</b>', group, formatSlot(change.before)].join('\n');
}

/** True when nothing in the change is still ahead of us (both slots in the past) — no message then. */
function allInPast(change: LessonChange, today: Date): boolean {
  const days = change.kind === 'moved' ? [change.before.date, change.after.date] : [change.before.date];
  return days.every((d) => d.getTime() < today.getTime());
}

export function notifyLessonChange(lesson: { organizationId: string; groupId: string }, change: LessonChange, roomName?: string | null): void {
  void (async () => {
    try {
      if (!(await orgBotToken(lesson.organizationId))) return;
      if (allInPast(change, await orgToday(lesson.organizationId))) return;
      const group = await prisma.group.findFirst({
        where: { id: lesson.groupId, organizationId: lesson.organizationId },
        select: { name: true, teacherId: true },
      });
      if (!group) return;
      const accounts = await prisma.telegramAccount.findMany({
        where: {
          organizationId: lesson.organizationId,
          OR: [
            {
              role: 'STUDENT',
              student: { deletedAt: null, enrollments: { some: { groupId: lesson.groupId, status: 'ACTIVE' } } },
            },
            ...(group.teacherId ? [{ role: 'MENTOR' as const, teacherId: group.teacherId }] : []),
          ],
        },
        select: { chatId: true },
      });
      const chats = [...new Set(accounts.map((a) => a.chatId.toString()))];
      const text = lessonChangeText(group.name, change, roomName);
      let sent = 0;
      for (const chat of chats) {
        if (await sendTelegramMessage(lesson.organizationId, chat, text)) sent++;
        await new Promise((r) => setTimeout(r, 60)); // stay well under Telegram's ~30 msg/s
      }
      logger.info({ groupId: lesson.groupId, kind: change.kind, recipients: chats.length, sent }, 'Lesson change sent to Telegram');
    } catch (err) {
      logger.error({ err }, 'notifyLessonChange failed');
    }
  })();
}
