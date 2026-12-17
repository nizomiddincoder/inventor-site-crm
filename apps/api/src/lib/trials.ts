/**
 * Trial lessons. A lead who comes for a trial joins a group that is still being
 * collected, as a student whose enrollment owes nothing. Once the group has held
 * TRIAL_LESSONS lessons it becomes active: every trial enrollment gets its price
 * (and so shows among the debtors until paid), and the teacher and the students
 * are told by the centre's bot.
 */
import { prisma } from './prisma';
import { logger } from './logger';
import { orgBotToken, sendTelegramMessage, tgEscape } from './telegram';
import { orgToday } from './org-time';
import { ORG_MANAGER_ROLES, notifyOrgRoles } from './notifications';
import { DEFAULT_TIMEZONE, NotificationType, utcCalendarDay } from '@edu-crm/shared';
import type { Prisma } from '@prisma/client';

export const TRIAL_LESSONS = 3;

const money = (n: number) => `${Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ')} so‘m`;

/** Lessons of a group that have taken place: marked as held, or their time has passed. */
export async function heldLessons(group: { id: string; organizationId: string }): Promise<number> {
  const today = await orgToday(group.organizationId);
  const org = await prisma.organization.findUnique({ where: { id: group.organizationId }, select: { timezone: true } });
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: org?.timezone || DEFAULT_TIMEZONE }).format(new Date());
  return prisma.lesson.count({
    where: {
      groupId: group.id,
      status: { not: 'CANCELLED' },
      OR: [{ status: 'COMPLETED' }, { date: { lt: utcCalendarDay(today) } }, { date: utcCalendarDay(today), endTime: { lte: clock } }],
    },
  });
}

/** Sends one message to each linked chat of these students and, if given, the teacher. */
async function tell(organizationId: string, studentIds: string[], teacherId: string | null, forStudent: (studentId: string) => string, forTeacher: string): Promise<void> {
  if (!(await orgBotToken(organizationId))) return;
  const accounts = await prisma.telegramAccount.findMany({
    where: {
      organizationId,
      OR: [{ role: 'STUDENT' as const, studentId: { in: studentIds } }, ...(teacherId ? [{ role: 'MENTOR' as const, teacherId }] : [])],
    },
    select: { chatId: true, role: true, studentId: true },
  });
  const seen = new Set<string>();
  for (const a of accounts) {
    const chat = a.chatId.toString();
    if (seen.has(chat)) continue;
    seen.add(chat);
    await sendTelegramMessage(organizationId, chat, a.role === 'MENTOR' ? forTeacher : forStudent(a.studentId!));
    await new Promise((r) => setTimeout(r, 60)); // stay well under Telegram's ~30 msg/s
  }
}

/** A new trial student: the teacher learns who is coming, the student where and when. */
export function announceTrial(groupId: string, studentId: string): void {
  void (async () => {
    try {
      const [group, student] = await Promise.all([
        prisma.group.findUnique({ where: { id: groupId }, select: { name: true, organizationId: true, teacherId: true, startTime: true, endTime: true } }),
        prisma.student.findUnique({ where: { id: studentId }, select: { fullName: true, phone: true } }),
      ]);
      if (!group || !student) return;
      await tell(
        group.organizationId,
        [studentId],
        group.teacherId,
        () => `👋 Assalomu alaykum, ${tgEscape(student.fullName)}!\nSiz <b>${tgEscape(group.name)}</b> guruhida ${TRIAL_LESSONS} ta sinov darsiga yozildingiz.\n🕒 Dars vaqti: ${group.startTime}–${group.endTime}`,
        `🆕 <b>${tgEscape(group.name)}</b> guruhiga sinov o‘quvchisi qo‘shildi: ${tgEscape(student.fullName)}`
      );
    } catch (err) {
      logger.error({ err }, 'announceTrial failed');
    }
  })();
}

/** Puts the price on every trial place of a group (they owe from now on) and counts their leads as enrolled. */
async function priceTrials(tx: Prisma.TransactionClient, groupId: string) {
  const rows = await tx.enrollment.findMany({ where: { groupId, trial: true, status: 'ACTIVE' }, select: { id: true, studentId: true, price: true, discount: true } });
  for (const e of rows) {
    await tx.enrollment.update({ where: { id: e.id }, data: { trial: false, finalPrice: Number(e.price) - Number(e.discount) } });
  }
  await tx.lead.updateMany({ where: { convertedStudentId: { in: rows.map((e) => e.studentId) }, status: 'TRIAL' }, data: { status: 'ENROLLED' } });
  return rows;
}

/** Ends the trial of every collecting group that has held its lessons. Safe to call at any time. */
export async function finishTrials(where: { organizationId?: string; groupId?: string } = {}): Promise<number> {
  const groups = await prisma.group.findMany({
    where: {
      id: where.groupId,
      organizationId: where.organizationId,
      status: 'RECRUITING',
      deletedAt: null,
      enrollments: { some: { trial: true, status: 'ACTIVE' } },
    },
    select: { id: true, name: true, organizationId: true, teacherId: true },
  });
  let finished = 0;
  for (const group of groups) {
    if ((await heldLessons(group)) < TRIAL_LESSONS) continue;
    const trials = await prisma.$transaction(async (tx) => {
      // only one caller gets to switch the group on
      const switched = await tx.group.updateMany({ where: { id: group.id, status: 'RECRUITING' }, data: { status: 'ACTIVE' } });
      if (!switched.count) return null;
      return priceTrials(tx, group.id);
    });
    if (!trials) continue;
    finished += 1;
    logger.info({ groupId: group.id, students: trials.length }, 'Trial lessons over: group is active');
    try {
      await notifyOrgRoles(group.organizationId, ORG_MANAGER_ROLES, {
        type: NotificationType.NEW_GROUP,
        title: 'Guruh faollashdi',
        message: `${group.name}: ${TRIAL_LESSONS} ta sinov darsi o‘tdi, ${trials.length} o‘quvchi to‘lov qilishi kerak`,
        entityType: 'Group',
        entityId: group.id,
      });
      const price = new Map(trials.map((e) => [e.studentId, Number(e.price) - Number(e.discount)]));
      await tell(
        group.organizationId,
        trials.map((e) => e.studentId),
        group.teacherId,
        (id) => `✅ Sinov darslari tugadi — <b>${tgEscape(group.name)}</b> guruhi ishga tushdi.\n💳 Kurs to‘lovi: ${money(price.get(id) ?? 0)}. To‘lovni markazga amalga oshiring.`,
        `✅ <b>${tgEscape(group.name)}</b> guruhi faollashdi: ${trials.length} ta o‘quvchi.`
      );
    } catch (err) {
      logger.error({ err }, 'finishTrials notification failed');
    }
  }
  return finished;
}

/** The teacher and the students of a group, told that it has started, finished or been called off. */
export function announceGroupStatus(groupId: string, status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED'): void {
  void (async () => {
    try {
      const group = await prisma.group.findUnique({ where: { id: groupId }, select: { name: true, organizationId: true, teacherId: true } });
      if (!group) return;
      const rows = await prisma.enrollment.findMany({ where: { groupId, status: { not: 'CANCELLED' } }, select: { studentId: true, finalPrice: true, paidAmount: true } });
      const debt = new Map(rows.map((e) => [e.studentId, Number(e.finalPrice) - Number(e.paidAmount)]));
      const name = `<b>${tgEscape(group.name)}</b>`;
      const text = {
        ACTIVE: { student: `✅ ${name} guruhi ishga tushdi. Darslarda kutamiz!`, teacher: `✅ ${name} guruhi faollashdi: ${rows.length} ta o‘quvchi.` },
        COMPLETED: { student: `🎓 ${name} guruhida o‘qish yakunlandi. Rahmat!`, teacher: `🎓 ${name} guruhi yakunlandi.` },
        CANCELLED: { student: `⚠️ ${name} guruhi bekor qilindi. Markaz siz bilan bog‘lanadi.`, teacher: `⚠️ ${name} guruhi bekor qilindi.` },
      }[status];
      await tell(
        group.organizationId,
        rows.map((e) => e.studentId),
        group.teacherId,
        (id) => (status === 'ACTIVE' && (debt.get(id) ?? 0) > 0 ? `${text.student}\n💳 To‘lov: ${money(debt.get(id)!)}` : text.student),
        text.teacher
      );
    } catch (err) {
      logger.error({ err }, 'announceGroupStatus failed');
    }
  })();
}

/** A group switched on by hand ends its trial the same way as after the lessons. */
export async function activateTrials(groupId: string): Promise<void> {
  await prisma.$transaction((tx) => priceTrials(tx, groupId));
}

/** A student moved to another group: they, the new teacher and the old one are told. */
export function announceTransfer(studentId: string, fromGroupId: string | null, toGroupId: string): void {
  void (async () => {
    try {
      const [student, from, to] = await Promise.all([
        prisma.student.findUnique({ where: { id: studentId }, select: { fullName: true, organizationId: true } }),
        fromGroupId ? prisma.group.findUnique({ where: { id: fromGroupId }, select: { name: true, teacherId: true } }) : null,
        prisma.group.findUnique({ where: { id: toGroupId }, select: { name: true, teacherId: true, startTime: true, endTime: true } }),
      ]);
      if (!student || !to) return;
      const who = tgEscape(student.fullName);
      await tell(
        student.organizationId,
        [studentId],
        to.teacherId,
        () => `🔁 Siz <b>${tgEscape(to.name)}</b> guruhiga o‘tkazildingiz.\n🕒 Dars vaqti: ${to.startTime}–${to.endTime}`,
        `🔁 <b>${tgEscape(to.name)}</b> guruhiga o‘quvchi qo‘shildi: ${who}`
      );
      if (from?.teacherId && from.teacherId !== to.teacherId) {
        await tell(student.organizationId, [], from.teacherId, () => '', `🔁 ${who} <b>${tgEscape(from.name)}</b> guruhidan <b>${tgEscape(to.name)}</b> guruhiga o‘tkazildi.`);
      }
    } catch (err) {
      logger.error({ err }, 'announceTransfer failed');
    }
  })();
}

/** Groups whose last day has passed are finished, and their people are told. */
export async function finishEndedGroups(): Promise<void> {
  const groups = await prisma.group.findMany({ where: { status: 'ACTIVE', deletedAt: null, endDate: { not: null } }, select: { id: true, organizationId: true, endDate: true } });
  for (const g of groups) {
    if (g.endDate! >= utcCalendarDay(await orgToday(g.organizationId))) continue;
    const done = await prisma.group.updateMany({ where: { id: g.id, status: 'ACTIVE' }, data: { status: 'COMPLETED' } });
    if (done.count) announceGroupStatus(g.id, 'COMPLETED');
  }
}
