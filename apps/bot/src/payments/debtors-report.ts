import { Prisma } from '@prisma/client';
import { calendarDay, formatCurrency } from '@edu-crm/shared';
import { prisma, logger } from '../db';
import { esc } from '../menu';
import { adminChatIds } from '../notify';
import { formatCalendarDay } from '../time';
import { dayInZone, daysBetween, hhmmToMinutes, isoWeekKey, localMinutes } from './schedule';

export interface DebtorRow {
  studentName: string;
  phone: string;
  course: string;
  group: string;
  totalPrice: number;
  paid: number;
  debt: number;
  dueDate: Date | null;
  daysLate: number; // > 0 = overdue
}

export interface ReportDeps {
  sendHtml: (chatId: string, html: string) => Promise<boolean>;
  sendDocument: (chatId: string, file: Buffer, filename: string, caption: string) => Promise<boolean>;
}

/** Same debt definition as the CRM (Debts page / dashboard): ACTIVE enrollments, finalPrice − paidAmount > 0. */
export async function collectDebtors(org: { id: string; timezone: string }, now = new Date()): Promise<DebtorRow[]> {
  const today = calendarDay(org.timezone, 0, now);
  const rows = await prisma.enrollment.findMany({
    where: {
      organizationId: org.id,
      status: 'ACTIVE',
      finalPrice: { gt: 0 },
      paidAmount: { lt: prisma.enrollment.fields.finalPrice },
      student: { deletedAt: null },
    },
    include: {
      student: { select: { fullName: true, phone: true } },
      course: { select: { name: true } },
      group: { select: { name: true } },
    },
  });
  return rows
    .map((e) => {
      const due = e.endDate ? dayInZone(e.endDate, org.timezone) : null;
      return {
        studentName: e.student.fullName,
        phone: e.student.phone,
        course: e.course.name,
        group: e.group?.name ?? '',
        totalPrice: Number(e.finalPrice),
        paid: Number(e.paidAmount),
        debt: Number(e.finalPrice) - Number(e.paidAmount),
        dueDate: due,
        daysLate: due ? Math.max(0, daysBetween(due, today)) : 0,
      };
    })
    .sort((a, b) => b.debt - a.debt);
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** UTF-8 with BOM so Excel shows Uzbek letters correctly. */
export function debtorsCsv(rows: DebtorRow[]): Buffer {
  const header = ["O'quvchi", 'Telefon', 'Kurs', 'Guruh', 'Narx', "To'langan", 'Qarz', 'Muddat', 'Kechikish (kun)'];
  const lines = rows.map((r) =>
    [r.studentName, r.phone, r.course, r.group, r.totalPrice, r.paid, r.debt, r.dueDate ? r.dueDate.toISOString().slice(0, 10) : '', r.daysLate]
      .map(csvCell)
      .join(',')
  );
  return Buffer.from('﻿' + [header.join(','), ...lines].join('\n'), 'utf8');
}

export function debtorsSummaryText(rows: DebtorRow[], currency: string, today: Date): string {
  const total = rows.reduce((s, r) => s + r.debt, 0);
  const students = new Set(rows.map((r) => `${r.studentName}|${r.phone}`)).size;
  const overdue = rows.filter((r) => r.daysLate > 0);
  const top = rows.slice(0, 15).map((r, i) => {
    const late = r.daysLate > 0 ? ` · ⏰ ${r.daysLate} kun` : '';
    return `${i + 1}. ${esc(r.studentName)} — <b>${formatCurrency(r.debt, currency)}</b>\n   ${esc(r.phone)} · ${esc(r.course)}${late}`;
  });
  return [
    `📋 <b>Haftalik qarzdorlar hisoboti</b> — ${formatCalendarDay(today)}`,
    `💰 Jami qarz: <b>${formatCurrency(total, currency)}</b>`,
    `👥 Qarzdor o'quvchilar: ${students} (${rows.length} ta yozilish)`,
    `⏰ Muddati o'tgan: ${overdue.length} · ${formatCurrency(overdue.reduce((s, r) => s + r.debt, 0), currency)}`,
    '',
    rows.length ? `<b>Eng katta qarzlar:</b>\n${top.join('\n')}` : "🎉 Qarzdorlar yo'q.",
    rows.length > 15 ? `\nTo'liq ro'yxat — ilova qilingan CSV faylda.` : '',
  ]
    .join('\n')
    .slice(0, 4000);
}

/**
 * Weekly, on DEBTORS_REPORT_WEEKDAY at/after DEBTORS_REPORT_TIME (org timezone),
 * once per ISO week (JobRun key). Goes to org admins linked to the bot, plus an
 * in-app notification for every ORG_ADMIN.
 */
export async function runWeeklyDebtorsReport(
  org: { id: string; timezone: string; currency: string },
  deps: ReportDeps,
  opts: { weekday: number; time: string; now?: Date }
): Promise<{ sent: boolean; debtors?: number }> {
  const now = opts.now ?? new Date();
  const today = calendarDay(org.timezone, 0, now);
  if (today.getUTCDay() !== opts.weekday) return { sent: false };
  if (localMinutes(now, org.timezone) < hhmmToMinutes(opts.time)) return { sent: false };

  const key = `debtors-weekly:${org.id}:${isoWeekKey(today)}`;
  if (await prisma.jobRun.findUnique({ where: { key }, select: { key: true } })) return { sent: false };
  try {
    await prisma.jobRun.create({ data: { key } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { sent: false };
    throw err;
  }

  const rows = await collectDebtors(org, now);
  const text = debtorsSummaryText(rows, org.currency, today);
  const chats = await adminChatIds(org.id);
  for (const chatId of chats) {
    await deps.sendHtml(chatId, text);
    if (rows.length) {
      await deps.sendDocument(chatId, debtorsCsv(rows), `qarzdorlar-${today.toISOString().slice(0, 10)}.csv`, "To'liq qarzdorlar ro'yxati");
    }
  }
  const admins = await prisma.user.findMany({
    where: { organizationId: org.id, role: 'ORG_ADMIN', status: 'ACTIVE', deletedAt: null },
    select: { id: true },
  });
  if (admins.length) {
    const total = rows.reduce((s, r) => s + r.debt, 0);
    await prisma.notification.createMany({
      data: admins.map((u) => ({
        organizationId: org.id,
        userId: u.id,
        type: 'PAYMENT_OVERDUE' as const,
        title: 'Weekly debtors report',
        message: `${rows.length} enrollments in debt, total ${formatCurrency(total, org.currency)}`,
      })),
    });
  }
  logger.info({ debtors: rows.length, chats: chats.length }, 'weekly debtors report sent');
  return { sent: true, debtors: rows.length };
}
