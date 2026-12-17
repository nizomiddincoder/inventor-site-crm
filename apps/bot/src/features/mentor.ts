import type { Bot } from 'grammy';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { calendarDay, formatCalendarDay } from '../time';
import { prisma } from '../db';

const GROUP_STATUS_LABEL: Record<string, string> = {
  RECRUITING: "To'ldirilmoqda",
  ACTIVE: 'Faol',
};

/**
 * Lessons are matched by the group's CURRENT teacher, not Lesson.teacherId:
 * the CRM does not update Lesson.teacherId when a group changes teacher.
 */
async function mentorLessons(ctx: BotContext, fromOffset: number, toOffset: number) {
  return prisma.lesson.findMany({
    where: {
      organizationId: ctx.org.id,
      status: { not: 'CANCELLED' },
      date: { gte: calendarDay(ctx.org.timezone, fromOffset), lt: calendarDay(ctx.org.timezone, toOffset) },
      group: { teacherId: ctx.account!.teacherId!, deletedAt: null },
    },
    include: {
      group: {
        select: {
          name: true,
          course: { select: { name: true } },
          _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
        },
      },
      room: { select: { name: true } },
      _count: { select: { attendances: true } },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    take: 50,
  });
}

type MentorLesson = Awaited<ReturnType<typeof mentorLessons>>[number];

function lessonLine(l: MentorLesson): string {
  const room = l.room?.name ? ` · ${esc(l.room.name)}` : '';
  const marked = l._count.attendances > 0 ? '✅ davomat belgilangan' : '⏳ davomat belgilanmagan';
  return (
    `🕘 ${l.startTime}–${l.endTime} · <b>${esc(l.group.name)}</b> (${esc(l.group.course.name)})${room}\n` +
    `   O'quvchilar: ${l.group._count.enrollments} · ${marked}`
  );
}

export function registerMentor(bot: Bot<BotContext>): void {
  bot.hears(BTN.todayLessons, requireRole('MENTOR'), async (ctx) => {
    const lessons = await mentorLessons(ctx, 0, 1);
    if (lessons.length === 0) {
      await ctx.reply("Bugun darslaringiz yo'q.");
      return;
    }
    await ctx.reply(
      `<b>Bugungi darslar — ${formatCalendarDay(calendarDay(ctx.org.timezone))}</b>\n\n${lessons.map(lessonLine).join('\n\n')}\n\n` +
        "Davomatni CRM'dagi «Davomat» bo'limida belgilang.",
      { parse_mode: 'HTML' }
    );
  });

  bot.hears(BTN.weekLessons, requireRole('MENTOR'), async (ctx) => {
    const lessons = await mentorLessons(ctx, 0, 7);
    if (lessons.length === 0) {
      await ctx.reply("Keyingi 7 kunda darslar yo'q.");
      return;
    }
    const byDay = new Map<string, MentorLesson[]>();
    for (const l of lessons) {
      const key = formatCalendarDay(l.date);
      byDay.set(key, [...(byDay.get(key) ?? []), l]);
    }
    const text = [...byDay.entries()]
      .map(([day, items]) => `📅 <b>${day}</b>\n${items.map(lessonLine).join('\n')}`)
      .join('\n\n');
    await ctx.reply(`<b>Haftalik jadval</b>\n\n${text}`, { parse_mode: 'HTML' });
  });

  bot.hears(BTN.myGroups, requireRole('MENTOR'), async (ctx) => {
    const groups = await prisma.group.findMany({
      where: {
        organizationId: ctx.org.id,
        teacherId: ctx.account!.teacherId!,
        deletedAt: null,
        status: { in: ['RECRUITING', 'ACTIVE'] },
      },
      include: {
        course: { select: { name: true } },
        room: { select: { name: true } },
        _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { name: 'asc' },
    });
    if (groups.length === 0) {
      await ctx.reply("Sizga biriktirilgan faol guruhlar yo'q.");
      return;
    }
    const dayNames = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];
    const text = groups
      .map((g) => {
        const days = [...g.days].sort().map((d) => dayNames[d]).join(', ');
        const cap = g.maxStudents ? `/${g.maxStudents}` : '';
        const room = g.room?.name ? ` · ${esc(g.room.name)}` : '';
        return (
          `👥 <b>${esc(g.name)}</b> — ${esc(g.course.name)}\n` +
          `   ${days} · ${g.startTime}–${g.endTime}${room}\n` +
          `   O'quvchilar: ${g._count.enrollments}${cap} · ${GROUP_STATUS_LABEL[g.status] ?? g.status}`
        );
      })
      .join('\n\n');
    await ctx.reply(text, { parse_mode: 'HTML' });
  });
}
