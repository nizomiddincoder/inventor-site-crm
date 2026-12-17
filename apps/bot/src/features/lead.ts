import { InlineKeyboard, type Bot } from 'grammy';
import { requireRole, type BotContext } from '../context';
import { notifyManagers, recordTelegramLead } from '../identity';
import { esc, menuKeyboard, type BotRole } from '../menu';
import { broadcast, salesChatIds, telegramSender } from '../notify';
import { env } from '../config';
import { prisma } from '../db';
import { BOT_LANGS, LANG_LABEL, allLangs, asLang, tr, type BotLang } from '../i18n';
import { getOnboarding } from '../onboarding';
import { botCourses, courseCard, courseListKeyboard, courseName, findBotCourse } from '../site-courses';

/** Language of this visitor: their saved choice, or the one picked during sign-up. */
export function langOf(ctx: BotContext): BotLang {
  if (ctx.account?.lang) return asLang(ctx.account.lang);
  const state = ctx.from ? getOnboarding(ctx.from.id) : undefined;
  return asLang(state?.lang);
}

export function languageKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const l of BOT_LANGS) kb.text(LANG_LABEL[l], `lang:${l}`);
  return kb;
}

/** Step 3 of the lead flow (also the «Kursga yozilish» button): pick a course to apply for. */
export async function sendCourseChoice(ctx: BotContext, text?: string): Promise<void> {
  const lang = langOf(ctx);
  const { courses } = await botCourses(ctx.org.id);
  await ctx.reply(courses.length ? text ?? tr(lang, 'courses.choose') : tr(lang, 'courses.none'), {
    reply_markup: courseListKeyboard(courses, lang, true, 'apply'),
  });
}

/** Course card (deep link t.me/<bot>?start=course_<slug> from the website, or the list). */
export async function sendCourseCard(ctx: BotContext, where: { id?: string; slug?: string }, edit = false): Promise<boolean> {
  const lang = langOf(ctx);
  const course = await findBotCourse(ctx.org.id, where);
  if (!course) return false;
  const { site } = await botCourses(ctx.org.id);
  const card = courseCard(course, ctx.org, lang, site);
  if (edit) await ctx.editMessageText(card.text, { parse_mode: 'HTML', reply_markup: card.keyboard }).catch(() => undefined);
  else await ctx.reply(card.text, { parse_mode: 'HTML', reply_markup: card.keyboard });
  return true;
}

export function registerLead(lead: Bot<BotContext>): void {
  lead.hears(allLangs('btn.courses'), requireRole('LEAD'), async (ctx) => {
    const lang = langOf(ctx);
    const { courses } = await botCourses(ctx.org.id);
    if (!courses.length) {
      await ctx.reply(tr(lang, 'courses.none'));
      return;
    }
    await ctx.reply(tr(lang, 'courses.title'), { reply_markup: courseListKeyboard(courses, lang, false, 'course') });
  });

  lead.callbackQuery('courses:list', async (ctx) => {
    const lang = langOf(ctx);
    const { courses } = await botCourses(ctx.org.id);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(tr(lang, 'courses.title'), { reply_markup: courseListKeyboard(courses, lang, false, 'course') }).catch(() => undefined);
  });

  lead.callbackQuery(/^course:(.+)$/, async (ctx) => {
    const shown = await sendCourseCard(ctx, { id: ctx.match[1]! }, true);
    await ctx.answerCallbackQuery(shown ? undefined : { text: tr(langOf(ctx), 'course.notFound'), show_alert: true });
  });

  lead.hears(allLangs('btn.apply'), requireRole('LEAD'), async (ctx) => {
    await sendCourseChoice(ctx);
  });

  lead.hears(allLangs('btn.ask'), requireRole('LEAD'), async (ctx) => {
    await ctx.reply(tr(langOf(ctx), 'ask.prompt'));
  });

  const askLanguage = async (ctx: BotContext) => {
    await ctx.reply(tr(langOf(ctx), 'lang.ask'), { reply_markup: languageKeyboard() });
  };
  lead.hears(allLangs('btn.lang'), askLanguage);
  lead.command(['til', 'lang', 'language'], askLanguage);

  // Language picked: saved on the account (and the lead) when known. During sign-up the
  // choice is handled by the onboarding flow (features/common.ts), which runs first.
  lead.callbackQuery(/^lang:(uz-latn|uz-cyrl|ru)$/, async (ctx) => {
    const lang = ctx.match[1] as BotLang;
    await ctx.answerCallbackQuery({ text: LANG_LABEL[lang] });
    if (!ctx.account) return;
    ctx.account = await prisma.telegramAccount.update({ where: { id: ctx.account.id }, data: { lang } });
    if (ctx.account.leadId) await prisma.lead.update({ where: { id: ctx.account.leadId }, data: { preferredLang: lang } }).catch(() => undefined);
    await ctx.editMessageText(tr(lang, 'lang.saved')).catch(() => undefined);
    await ctx.reply(tr(lang, 'menu.choose'), { reply_markup: menuKeyboard(ctx.account.role as BotRole, lang) });
  });

  lead.callbackQuery(/^apply:(.+)$/, requireRole('LEAD'), async (ctx) => {
    const lang = langOf(ctx);
    const choice = ctx.match[1]!;
    const course = choice === 'none' ? null : await findBotCourse(ctx.org.id, { id: choice });
    if (choice !== 'none' && !course) {
      await ctx.answerCallbackQuery({ text: tr(lang, 'course.notFound'), show_alert: true });
      return;
    }

    const account = ctx.account!;
    let leadId = account.leadId;
    if (!leadId) {
      // The CRM lead was deleted/converted meanwhile — record it again (de-duplicated by phone).
      const recorded = await recordTelegramLead(
        ctx.org,
        { telegramUserId: ctx.from.id, chatId: ctx.chat?.id ?? ctx.from.id, username: ctx.from.username, firstName: ctx.from.first_name, lastName: ctx.from.last_name },
        account.phone
      );
      leadId = recorded.leadId;
      ctx.account = await prisma.telegramAccount.update({ where: { id: account.id }, data: { leadId } });
    }

    const updated = await prisma.lead.update({
      where: { id: leadId },
      data: {
        ...(course ? { courseId: course.id } : {}),
        preferredLang: lang,
        lastContactAt: new Date(),
        activities: {
          create: {
            organizationId: ctx.org.id,
            type: 'NOTE',
            message: course ? `Telegram bot: requested enrollment in "${course.name}"` : 'Telegram bot: not sure which course — asked for advice',
          },
        },
      },
      select: { id: true, fullName: true, phone: true, campaign: true, telegramUsername: true, awaitingResponseSince: true },
    });
    if (!updated.awaitingResponseSince) {
      await prisma.lead.update({ where: { id: updated.id }, data: { awaitingResponseSince: new Date(), slaAlertedAt: null } });
    }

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

    await ctx.answerCallbackQuery({ text: tr(lang, 'apply.toast') });
    await ctx.editMessageText(
      course ? tr(lang, 'apply.done', { course: esc(courseName(course, lang)) }) : tr(lang, 'apply.doneAdvice'),
      { parse_mode: 'HTML' }
    );
  });
}
