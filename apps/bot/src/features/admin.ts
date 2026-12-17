import type { Bot } from 'grammy';
import { formatCurrency } from '@edu-crm/shared';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { calendarDay, formatInstantDate, zonedDayStart } from '../time';
import { prisma } from '../db';

const LEAD_SOURCE_UZ: Record<string, string> = {
  INSTAGRAM: 'Instagram',
  TELEGRAM: 'Telegram',
  WEBSITE: 'Sayt',
  REFERRAL: 'Tavsiya',
  WALK_IN: 'Yuzma-yuz',
  PHONE: 'Telefon',
  ADVERTISEMENT: 'Reklama',
  OTHER: 'Boshqa',
};

export function registerAdmin(bot: Bot<BotContext>): void {
  bot.hears(BTN.todayReport, requireRole('ADMIN'), async (ctx) => {
    const organizationId = ctx.org.id;
    const tz = ctx.org.timezone;
    const dayStart = zonedDayStart(tz);
    const dayEnd = zonedDayStart(tz, 1);
    const money = (n: number) => formatCurrency(n, ctx.org.currency);

    const [newLeads, paymentsToday, lessonsToday, activeStudents, debtAgg] = await Promise.all([
      prisma.lead.count({ where: { organizationId, deletedAt: null, createdAt: { gte: dayStart, lt: dayEnd } } }),
      prisma.payment.aggregate({
        where: { organizationId, deletedAt: null, paidAt: { gte: dayStart, lt: dayEnd } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.lesson.count({
        where: { organizationId, status: { not: 'CANCELLED' }, date: calendarDay(tz) },
      }),
      prisma.student.count({ where: { organizationId, deletedAt: null, status: 'ACTIVE' } }),
      // Same formula as the CRM dashboard (apps/api dashboard.routes.ts).
      prisma.enrollment.aggregate({
        where: { organizationId, status: 'ACTIVE', finalPrice: { gt: 0 } },
        _sum: { finalPrice: true, paidAmount: true },
      }),
    ]);
    const totalDebt = Math.max(0, Number(debtAgg._sum.finalPrice ?? 0) - Number(debtAgg._sum.paidAmount ?? 0));

    await ctx.reply(
      [
        `<b>📊 Bugungi hisobot — ${formatInstantDate(new Date(), tz)}</b>`,
        '',
        `🆕 Yangi lidlar: <b>${newLeads}</b>`,
        `💰 Bugungi tushum: <b>${money(Number(paymentsToday._sum.amount ?? 0))}</b> (${paymentsToday._count._all} ta to'lov)`,
        `📅 Bugungi darslar: <b>${lessonsToday}</b>`,
        `🎓 Faol o'quvchilar: <b>${activeStudents}</b>`,
        `⚠️ Umumiy qarz: <b>${money(totalDebt)}</b>`,
      ].join('\n'),
      { parse_mode: 'HTML' }
    );
  });

  bot.hears(BTN.newLeads, requireRole('ADMIN'), async (ctx) => {
    const leads = await prisma.lead.findMany({
      where: { organizationId: ctx.org.id, deletedAt: null, status: 'NEW' },
      include: { course: { select: { name: true } }, assignedTo: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    if (leads.length === 0) {
      await ctx.reply("Yangi (ishlov berilmagan) lidlar yo'q. 👍");
      return;
    }
    const text = leads
      .map((l) => {
        const course = l.course ? ` · ${esc(l.course.name)}` : '';
        const manager = l.assignedTo ? esc(l.assignedTo.fullName) : 'biriktirilmagan';
        const source = LEAD_SOURCE_UZ[l.source] ?? l.source;
        return (
          `👤 <b>${esc(l.fullName)}</b> — ${esc(l.phone)}${course}\n` +
          `   Manba: ${esc(source)} · Menejer: ${manager} · ${formatInstantDate(l.createdAt, ctx.org.timezone)}`
        );
      })
      .join('\n\n');
    await ctx.reply(`<b>Yangi lidlar (oxirgi 10 ta)</b>\n\n${text}`, { parse_mode: 'HTML' });
  });

  bot.hears(BTN.debtors, requireRole('ADMIN'), async (ctx) => {
    const enrollments = await prisma.enrollment.findMany({
      where: {
        organizationId: ctx.org.id,
        status: 'ACTIVE',
        finalPrice: { gt: 0 },
        paidAmount: { lt: prisma.enrollment.fields.finalPrice },
      },
      include: { student: { select: { fullName: true, phone: true } }, course: { select: { name: true } } },
      take: 1000,
    });
    if (enrollments.length === 0) {
      await ctx.reply("Qarzdorlar yo'q. 🎉");
      return;
    }
    const now = new Date();
    const rows = enrollments
      .map((e) => ({ e, debt: Number(e.finalPrice) - Number(e.paidAmount) }))
      .sort((a, b) => b.debt - a.debt);
    const total = rows.reduce((s, r) => s + r.debt, 0);
    const text = rows
      .slice(0, 10)
      .map(({ e, debt }, i) => {
        const overdue = e.endDate && e.endDate < now ? ' · ⏰ muddati o\'tgan' : '';
        return `${i + 1}. <b>${esc(e.student.fullName)}</b> — ${formatCurrency(debt, ctx.org.currency)}\n   ${esc(e.student.phone)} · ${esc(e.course.name)}${overdue}`;
      })
      .join('\n\n');
    await ctx.reply(
      `<b>⚠️ Eng katta qarzdorlar</b>\nJami: ${formatCurrency(total, ctx.org.currency)} (${rows.length} ta yozilish)\n\n${text}`,
      { parse_mode: 'HTML' }
    );
  });
}
