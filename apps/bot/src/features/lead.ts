import { InlineKeyboard, type Bot } from 'grammy';
import { formatCurrency } from '@edu-crm/shared';
import { requireRole, type BotContext } from '../context';
import { notifyManagers, recordTelegramLead } from '../identity';
import { BTN, esc } from '../menu';
import { broadcast, salesChatIds, telegramSender } from '../notify';
import { env } from '../config';
import { prisma } from '../db';

/** Callback data for "not sure yet / need advice". */
const NO_COURSE = 'none';

async function activeCourses(organizationId: string) {
  return prisma.course.findMany({
    where: { organizationId, deletedAt: null, status: 'ACTIVE' },
    select: { id: true, name: true, price: true, durationMonths: true, lessonsCount: true, description: true },
    orderBy: { name: 'asc' },
    take: 30,
  });
}

/** Step 3 of the lead flow (also the «Kursga yozilish» button). */
export async function sendCourseChoice(ctx: BotContext, text: string): Promise<void> {
  const courses = await activeCourses(ctx.org.id);
  const kb = new InlineKeyboard();
  for (const c of courses) kb.text(c.name.slice(0, 60), `apply:${c.id}`).row();
  kb.text("🤔 Hali aniq emas — maslahat kerak", `apply:${NO_COURSE}`);
  await ctx.reply(courses.length ? text : "Hozircha faol kurslar ro'yxati yo'q — menejerimiz maslahat beradi.", {
    reply_markup: kb,
  });
}

export function registerLead(lead: Bot<BotContext>): void {
  lead.hears(BTN.courses, requireRole('LEAD'), async (ctx) => {
    const courses = await activeCourses(ctx.org.id);
    if (courses.length === 0) {
      await ctx.reply("Hozircha faol kurslar yo'q.");
      return;
    }
    const text = courses
      .map((c) => {
        const parts = [`📘 <b>${esc(c.name)}</b> — ${formatCurrency(Number(c.price), ctx.org.currency)}`];
        const meta = [
          c.durationMonths ? `${c.durationMonths} oy` : null,
          c.lessonsCount ? `${c.lessonsCount} ta dars` : null,
        ].filter(Boolean);
        if (meta.length) parts.push(meta.join(' · '));
        if (c.description) parts.push(esc(c.description.slice(0, 200)));
        return parts.join('\n');
      })
      .join('\n\n');
    await ctx.reply(text, { parse_mode: 'HTML' });
  });

  lead.hears(BTN.apply, requireRole('LEAD'), async (ctx) => {
    await sendCourseChoice(ctx, 'Qaysi kursga yozilmoqchisiz?');
  });

  lead.callbackQuery(/^apply:(.+)$/, requireRole('LEAD'), async (ctx) => {
    const choice = ctx.match[1]!;
    const course =
      choice === NO_COURSE
        ? null
        : await prisma.course.findFirst({
            where: { id: choice, organizationId: ctx.org.id, deletedAt: null, status: 'ACTIVE' },
            select: { id: true, name: true },
          });
    if (choice !== NO_COURSE && !course) {
      await ctx.answerCallbackQuery({ text: 'Kurs topilmadi', show_alert: true });
      return;
    }

    const account = ctx.account!;
    let leadId = account.leadId;
    if (!leadId) {
      // The CRM lead was deleted/converted meanwhile — record it again (de-duplicated by phone).
      const recorded = await recordTelegramLead(
        ctx.org,
        {
          telegramUserId: ctx.from.id,
          chatId: ctx.chat?.id ?? ctx.from.id,
          username: ctx.from.username,
          firstName: ctx.from.first_name,
          lastName: ctx.from.last_name,
        },
        account.phone
      );
      leadId = recorded.leadId;
      ctx.account = await prisma.telegramAccount.update({ where: { id: account.id }, data: { leadId } });
    }

    const updated = await prisma.lead.update({
      where: { id: leadId },
      data: {
        ...(course ? { courseId: course.id } : {}),
        lastContactAt: new Date(),
        activities: {
          create: {
            organizationId: ctx.org.id,
            type: 'NOTE',
            message: course
              ? `Telegram bot: requested enrollment in "${course.name}"`
              : 'Telegram bot: not sure which course — asked for advice',
          },
        },
      },
      select: { id: true, fullName: true, phone: true, campaign: true, telegramUsername: true },
    });

    await notifyManagers(ctx.org.id, {
      type: 'NEW_LEAD',
      title: 'Course request (Telegram)',
      message: `${updated.fullName} (${updated.phone}) — ${course ? course.name : 'needs advice'}`,
      entityType: 'Lead',
      entityId: updated.id,
    });
    const lines = [
      '🆕 <b>Yangi ariza</b> (Telegram bot)',
      `👤 ${esc(updated.fullName)}`,
      `📞 ${esc(updated.phone)}${updated.telegramUsername ? ` · ${esc(updated.telegramUsername)}` : ''}`,
      `📚 Kurs: ${course ? esc(course.name) : 'aniq emas — maslahat kerak'}`,
      updated.campaign ? `📣 Manba: ${esc(updated.campaign)}` : null,
      env.CRM_URL ? `🔗 ${esc(`${env.CRM_URL.replace(/\/+$/, '')}/leads/${updated.id}`)}` : null,
    ].filter(Boolean);
    await broadcast(telegramSender(ctx.api), await salesChatIds(ctx.org.id), lines.join('\n'));

    await ctx.answerCallbackQuery({ text: 'Ariza qabul qilindi' });
    await ctx.editMessageText(
      course
        ? `✅ <b>${esc(course.name)}</b> kursiga arizangiz qabul qilindi.\nMenejerimiz tez orada siz bilan bog'lanadi.`
        : "✅ Arizangiz qabul qilindi. Menejerimiz siz bilan bog'lanib, mos kursni tanlashga yordam beradi.",
      { parse_mode: 'HTML' }
    );
  });
}
