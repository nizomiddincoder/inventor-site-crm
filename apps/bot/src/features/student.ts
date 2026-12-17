import type { Bot } from 'grammy';
import { formatCurrency, percent } from '@edu-crm/shared';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { calendarDay, formatCalendarDay, formatInstantDate } from '../time';
import { prisma } from '../db';

const ATTENDANCE_LABEL: Record<string, string> = {
  PRESENT: '✅ Keldi',
  LATE: '🕒 Kechikdi',
  ABSENT: '❌ Kelmadi',
  EXCUSED: '📝 Sababli',
};

export function registerStudent(bot: Bot<BotContext>): void {
  bot.hears(BTN.mySchedule, requireRole('STUDENT'), async (ctx) => {
    const studentId = ctx.account!.studentId!;
    const enrollments = await prisma.enrollment.findMany({
      where: { organizationId: ctx.org.id, studentId, status: 'ACTIVE', groupId: { not: null } },
      select: { groupId: true },
    });
    const groupIds = enrollments.map((e) => e.groupId!);
    if (groupIds.length === 0) {
      await ctx.reply("Siz hali hech qaysi guruhga biriktirilmagansiz.");
      return;
    }
    const lessons = await prisma.lesson.findMany({
      where: {
        organizationId: ctx.org.id,
        groupId: { in: groupIds },
        status: { not: 'CANCELLED' },
        date: { gte: calendarDay(ctx.org.timezone), lt: calendarDay(ctx.org.timezone, 7) },
      },
      include: { group: { select: { name: true } }, room: { select: { name: true } } },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: 30,
    });
    if (lessons.length === 0) {
      await ctx.reply("Keyingi 7 kunda darslar rejalashtirilmagan.");
      return;
    }
    const text = lessons
      .map((l) => {
        const room = l.room?.name ? ` · ${esc(l.room.name)}` : '';
        const topic = l.topic ? `\n   Mavzu: ${esc(l.topic)}` : '';
        return `📅 ${formatCalendarDay(l.date)}\n   ${l.startTime}–${l.endTime} · ${esc(l.group.name)}${room}${topic}`;
      })
      .join('\n\n');
    await ctx.reply(`<b>Keyingi 7 kunlik darslaringiz</b>\n\n${text}`, { parse_mode: 'HTML' });
  });

  bot.hears(BTN.myPayments, requireRole('STUDENT'), async (ctx) => {
    const studentId = ctx.account!.studentId!;
    const [enrollments, payments] = await Promise.all([
      prisma.enrollment.findMany({
        where: { organizationId: ctx.org.id, studentId, status: { in: ['ACTIVE', 'COMPLETED', 'FROZEN'] } },
        include: { course: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.payment.findMany({
        where: { organizationId: ctx.org.id, studentId, deletedAt: null },
        include: { enrollment: { select: { course: { select: { name: true } } } } },
        orderBy: { paidAt: 'desc' },
        take: 5,
      }),
    ]);
    if (enrollments.length === 0) {
      await ctx.reply("Sizda faol kurslar yo'q.");
      return;
    }
    const money = (n: number) => formatCurrency(n, ctx.org.currency);
    let totalDebt = 0;
    const courseLines = enrollments.map((e) => {
      const total = Number(e.finalPrice);
      const paid = Number(e.paidAmount);
      const debt = Math.max(0, total - paid);
      totalDebt += debt;
      const due = e.endDate && debt > 0 ? `\n   To'lov muddati: ${formatInstantDate(e.endDate, ctx.org.timezone)}` : '';
      return `📘 <b>${esc(e.course.name)}</b>\n   Narx: ${money(total)} · To'langan: ${money(paid)}\n   Qarz: <b>${money(debt)}</b>${due}`;
    });
    const paymentLines = payments.map(
      (p) => `• ${formatInstantDate(p.paidAt, ctx.org.timezone)} — ${money(Number(p.amount))} (${esc(p.enrollment.course.name)})`
    );
    const parts = [courseLines.join('\n\n'), `\n<b>Jami qarz: ${money(totalDebt)}</b>`];
    if (paymentLines.length) parts.push(`\n<b>So'nggi to'lovlar</b>\n${paymentLines.join('\n')}`);
    await ctx.reply(parts.join('\n'), { parse_mode: 'HTML' });
  });

  bot.hears(BTN.myAttendance, requireRole('STUDENT'), async (ctx) => {
    const studentId = ctx.account!.studentId!;
    const [byStatus, recent] = await Promise.all([
      prisma.attendance.groupBy({
        by: ['status'],
        where: { organizationId: ctx.org.id, studentId },
        _count: { _all: true },
      }),
      prisma.attendance.findMany({
        where: { organizationId: ctx.org.id, studentId },
        include: { lesson: { select: { date: true, startTime: true, group: { select: { name: true } } } } },
        orderBy: { lesson: { date: 'desc' } },
        take: 10,
      }),
    ]);
    const total = byStatus.reduce((s, a) => s + a._count._all, 0);
    if (total === 0) {
      await ctx.reply("Davomat hali belgilanmagan.");
      return;
    }
    const attended = byStatus
      .filter((a) => a.status === 'PRESENT' || a.status === 'LATE')
      .reduce((s, a) => s + a._count._all, 0);
    const lines = recent.map(
      (a) =>
        `${ATTENDANCE_LABEL[a.status] ?? a.status} — ${formatCalendarDay(a.lesson.date)} ${a.lesson.startTime} · ${esc(a.lesson.group.name)}`
    );
    await ctx.reply(
      `<b>Davomat: ${percent(attended, total)}%</b> (${attended}/${total} dars)\n\n<b>So'nggi darslar</b>\n${lines.join('\n')}`,
      { parse_mode: 'HTML' }
    );
  });
}
