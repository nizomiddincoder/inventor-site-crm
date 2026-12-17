import { InlineKeyboard } from 'grammy';
import { Prisma } from '@prisma/client';
import { calendarDay, formatCurrency } from '@edu-crm/shared';
import { prisma, logger } from '../db';
import { esc } from '../menu';
import type { RateLimiter } from '../broadcast/rate-limit';
import { formatCalendarDay } from '../time';
import { dayInZone, daysBetween, hhmmToMinutes, localMinutes, reminderKindFor } from './schedule';

export type SendWithButton = (chatId: string, html: string, keyboard?: InlineKeyboard) => Promise<boolean>;

export interface PaymentReminderOptions {
  time: string; // "HH:mm" — reminders go out from this local time
  now?: Date;
}

export interface PaymentReminderResult {
  checked: number;
  sent: Record<string, number>;
  noTelegram: number;
}

function reminderText(kind: string, debt: number, courseName: string, due: Date, daysLate: number, currency: string): string {
  const amount = `<b>${formatCurrency(debt, currency)}</b>`;
  const dueStr = formatCalendarDay(due);
  switch (kind) {
    case 'BEFORE_3D':
      return `🔔 <b>To'lov eslatmasi</b>\n📘 ${esc(courseName)}\n💰 To'lov: ${amount}\n📅 Muddat: ${dueStr}\n\nIltimos, o'z vaqtida to'lang.`;
    case 'DUE_DAY':
      return `📅 <b>Bugun to'lov kuni</b>\n📘 ${esc(courseName)}\n💰 To'lov: ${amount}\n\nTo'lagan bo'lsangiz, pastdagi tugma orqali chekni yuboring.`;
    default:
      return (
        `⚠️ <b>To'lov muddati ${daysLate} kun o'tdi</b>\n📘 ${esc(courseName)}\n💰 Qarz: ${amount}\n📅 Muddat edi: ${dueStr}\n\n` +
        "Iltimos, imkon qadar tezroq to'lang yoki administrator bilan bog'laning."
      );
  }
}

/**
 * Runs every minute; sends at most one reminder per enrollment per day,
 * only after PAYMENT_REMINDER_TIME (org timezone). Debt = finalPrice − paidAmount
 * of ACTIVE enrollments with a due date (Enrollment.endDate).
 */
export async function runPaymentReminders(
  org: { id: string; timezone: string; currency: string },
  deps: { send: SendWithButton; limiter: RateLimiter },
  opts: PaymentReminderOptions
): Promise<PaymentReminderResult> {
  const now = opts.now ?? new Date();
  const result: PaymentReminderResult = { checked: 0, sent: {}, noTelegram: 0 };
  if (localMinutes(now, org.timezone) < hhmmToMinutes(opts.time)) return result;

  const today = calendarDay(org.timezone, 0, now);
  const enrollments = await prisma.enrollment.findMany({
    where: {
      organizationId: org.id,
      status: 'ACTIVE',
      endDate: { not: null },
      finalPrice: { gt: 0 },
      paidAmount: { lt: prisma.enrollment.fields.finalPrice },
      student: { deletedAt: null },
    },
    include: {
      course: { select: { name: true } },
      student: { select: { telegramAccounts: { where: { role: 'STUDENT' }, select: { chatId: true } } } },
    },
  });

  for (const e of enrollments) {
    result.checked++;
    const due = dayInZone(e.endDate!, org.timezone);
    const kind = reminderKindFor(daysBetween(today, due));
    if (!kind) continue;
    const chats = [...new Set(e.student.telegramAccounts.map((a) => a.chatId.toString()))];
    if (chats.length === 0) {
      result.noTelegram++;
      continue;
    }
    // Claim: one row per enrollment × kind × due date (unique) — never sent twice.
    // Check first: this runs every minute, and a caught unique violation would
    // still be printed by Prisma's error log each time.
    const already = await prisma.paymentReminder.findUnique({
      where: { enrollmentId_kind_dueDate: { enrollmentId: e.id, kind, dueDate: due } },
      select: { id: true },
    });
    if (already) continue;
    try {
      await prisma.paymentReminder.create({ data: { organizationId: org.id, enrollmentId: e.id, kind, dueDate: due } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
      throw err;
    }
    const debt = Number(e.finalPrice) - Number(e.paidAmount);
    const text = reminderText(kind, debt, e.course.name, due, -daysBetween(today, due), org.currency);
    const kb = new InlineKeyboard().text("💳 To'lov qildim — chek yuborish", `pay:e:${e.id}`);
    let delivered = 0;
    for (const chatId of chats) {
      await deps.limiter.take();
      if (await deps.send(chatId, text, kb)) delivered++;
    }
    await prisma.paymentReminder.updateMany({ where: { enrollmentId: e.id, kind, dueDate: due }, data: { delivered } });
    result.sent[kind] = (result.sent[kind] ?? 0) + 1;
  }
  if (Object.keys(result.sent).length) logger.info(result, 'payment reminders sent');
  return result;
}
