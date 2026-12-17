import type { Bot } from 'grammy';
import { ASK_CONTACT_TEXT, type BotContext } from '../context';
import { linkAccount } from '../identity';
import {
  BTN,
  CONTACT_BUTTON,
  ROLE_LABEL,
  contactRequestKeyboard,
  esc,
  menuKeyboard,
  nameSuggestionKeyboard,
  type BotRole,
} from '../menu';
import { normalizeLeadPhone } from '../leads';
import { cleanPersonName, clearOnboarding, coursePayload, getOnboarding, linkPayload, parseStartPayload, setOnboarding } from '../onboarding';
import { prisma } from '../db';
import { langOf, languageKeyboard, sendCourseCard, sendCourseChoice } from './lead';
import { handleStudentLink } from './link';
import { LANG_LABEL, allLangs, asLang, tr, type BotLang } from '../i18n';
import { handleQrScan, isQrPayload } from './attendance';
import { handleSubscriptionClaim, isSubscriptionClaim } from './paid-channels';
import { cabinetHint, cabinetKeyboard, webAppEnabled } from '../webapp';

/** "Open my page" (Mini App) button under a separate message; nothing without an https address. */
async function offerCabinet(ctx: BotContext, role: BotRole): Promise<void> {
  if (!webAppEnabled()) return;
  const keyboard = cabinetKeyboard(ctx.me.id, role);
  if (keyboard) await ctx.reply(cabinetHint(role), { reply_markup: keyboard }).catch(() => undefined);
}

function welcomeText(ctx: BotContext, role: BotRole): string {
  const name = esc(ctx.from?.first_name);
  const org = esc(ctx.org.name);
  switch (role) {
    case 'ADMIN':
      return `Assalomu alaykum, ${name}! <b>${org}</b> boshqaruv menyusi.\nRol: ${ROLE_LABEL.ADMIN}`;
    case 'MENTOR':
      return `Assalomu alaykum, ${name}! Mentor menyusi: darslaringiz va guruhlaringiz.\nRol: ${ROLE_LABEL.MENTOR}`;
    case 'STUDENT':
      return `Assalomu alaykum, ${name}! Dars jadvalingiz, to'lovlar va davomatni shu yerdan ko'rasiz.\nRol: ${ROLE_LABEL.STUDENT}`;
    default:
      return tr(langOf(ctx), 'welcome.lead', { name, org });
  }
}

const ASK_NAME_TEXT = 'Ismingizni yozing (masalan: Aziz Karimov):';

/** "You are linked to profile X, groups …" — confirms which CRM profile the phone matched. */
async function linkedProfileText(ctx: BotContext): Promise<string | null> {
  const account = ctx.account;
  if (!account) return null;
  if (account.role === 'STUDENT' && account.studentId) {
    const student = await prisma.student.findUnique({
      where: { id: account.studentId },
      select: {
        fullName: true,
        enrollments: {
          where: { status: 'ACTIVE' },
          select: { course: { select: { name: true } }, group: { select: { name: true } } },
        },
      },
    });
    if (!student) return null;
    const groups = student.enrollments.map((e) => esc(e.group?.name ?? e.course.name)).join(', ');
    return (
      `🔗 Platformadagi profilingizga ulandingiz: <b>${esc(student.fullName)}</b>` +
      (groups ? `\nGuruhlar: ${groups}` : '') +
      '\nEndi dars eslatmalari shu yerga keladi.'
    );
  }
  if (account.role === 'MENTOR' && account.teacherId) {
    const teacher = await prisma.teacher.findUnique({
      where: { id: account.teacherId },
      select: { fullName: true, _count: { select: { groups: { where: { deletedAt: null, status: { in: ['RECRUITING', 'ACTIVE'] } } } } } },
    });
    if (!teacher) return null;
    return (
      `🔗 Mentor profilingizga ulandingiz: <b>${esc(teacher.fullName)}</b> (${teacher._count.groups} ta guruh)` +
      "\n«📝 Davomat» tugmasi orqali darsda davomat belgilaysiz."
    );
  }
  return null;
}

function askContactText(name: string): string {
  return (
    `Rahmat, <b>${esc(name)}</b>! Endi pastdagi «${CONTACT_BUTTON}» tugmasini bosing — ` +
    "menejerimiz shu raqam orqali siz bilan bog'lanadi."
  );
}

export function registerCommon(bot: Bot<BotContext>): void {
  // /start [payload] — payload comes from links like t.me/<bot>?start=reklama1
  // or from an attendance QR (t.me/<bot>?start=a_<lesson>_<exp>_<sig>).
  bot.command('start', async (ctx) => {
    // One-time CRM link for a student (t.me/<bot>?start=link_<token>).
    const linkToken = linkPayload(ctx.match);
    if (linkToken) {
      await handleStudentLink(ctx, linkToken);
      return;
    }
    // Paid channel: link a subscription bought on the website (no phone needed).
    if (isSubscriptionClaim(ctx.match)) {
      await handleSubscriptionClaim(ctx, ctx.match);
      return;
    }
    if (isQrPayload(ctx.match)) {
      if (ctx.account) {
        await handleQrScan(ctx, ctx.match);
        return;
      }
      setOnboarding(ctx.from!.id, { stage: 'contact', pendingQr: ctx.match });
      await ctx.reply(
        `Davomatni belgilash uchun avval «${CONTACT_BUTTON}» tugmasini bosing — sizni o'quvchilar ro'yxatidan topamiz.`,
        { reply_markup: contactRequestKeyboard() }
      );
      return;
    }
    const payload = parseStartPayload(ctx.match);
    // Website course page → t.me/<bot>?start=course_<slug>: the bot opens that course.
    const courseSlug = coursePayload(payload);

    if (ctx.account) {
      const role = ctx.account.role as BotRole;
      // A known lead followed a new ad link: remember where they came from.
      if (role === 'LEAD' && payload && ctx.account.leadId) {
        await prisma.lead.update({
          where: { id: ctx.account.leadId },
          data: {
            campaign: payload,
            activities: {
              create: { organizationId: ctx.org.id, type: 'NOTE', message: `Telegram bot: opened /start link "${payload}"` },
            },
          },
        });
      }
      await ctx.reply(welcomeText(ctx, role), { parse_mode: 'HTML', reply_markup: menuKeyboard(role, ctx.account.lang) });
      if (role === 'LEAD' && courseSlug) await sendCourseCard(ctx, { slug: courseSlug });
      await offerCabinet(ctx, role);
      return;
    }

    // New visitor: step 1 — language (then name, contact, course).
    const guess: BotLang = ctx.from?.language_code === 'ru' ? 'ru' : 'uz-latn';
    setOnboarding(ctx.from!.id, { stage: 'lang', payload, courseSlug: courseSlug ?? undefined, lang: guess });
    await ctx.reply(`${tr(guess, 'welcome.new', { org: esc(ctx.org.name) })}\n\n${tr(guess, 'lang.ask')}`, {
      parse_mode: 'HTML',
      reply_markup: languageKeyboard(),
    });
  });

  // Step 1 answer during sign-up (known accounts: features/lead.ts saves the choice).
  bot.callbackQuery(/^lang:(uz-latn|uz-cyrl|ru)$/, async (ctx, next) => {
    if (ctx.account) return next();
    const lang = ctx.match[1] as BotLang;
    const state = getOnboarding(ctx.from.id) ?? { stage: 'lang' as const };
    setOnboarding(ctx.from.id, { ...state, stage: 'name', lang });
    await ctx.answerCallbackQuery({ text: LANG_LABEL[lang] });
    await ctx.editMessageText(tr(lang, 'lang.saved')).catch(() => undefined);
    const suggestion = nameSuggestionKeyboard([ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' '));
    await ctx.reply(tr(lang, 'ask.name'), { reply_markup: suggestion ?? { remove_keyboard: true } });
  });

  // Step 1 answer: the typed name (only while we are waiting for it).
  bot.on('message:text', async (ctx, next) => {
    const state = ctx.account ? undefined : getOnboarding(ctx.from.id);
    // A name typed instead of picking a language is taken as the name (language stays the guess).
    if (!state || (state.stage !== 'name' && state.stage !== 'lang')) return next();
    const lang = asLang(state.lang);

    const name = cleanPersonName(ctx.message.text);
    if (!name) {
      await ctx.reply(tr(lang, 'ask.name.bad'));
      return;
    }
    setOnboarding(ctx.from.id, { ...state, stage: 'contact', name });
    await ctx.reply(tr(lang, 'ask.contact', { name: esc(name), button: tr(lang, 'btn.contact') }), {
      parse_mode: 'HTML',
      reply_markup: contactRequestKeyboard(lang),
    });
  });

  // Step 2: contact shared → link / record the lead → step 3 (course).
  bot.on('message:contact', async (ctx) => {
    const contact = ctx.message.contact;
    // Telegram only fills user_id when the user shares their OWN contact card.
    // Forwarded/typed contacts of other people must not grant their role.
    const state = ctx.from ? getOnboarding(ctx.from.id) : undefined;
    const lang = asLang(state?.lang ?? ctx.account?.lang);
    if (!ctx.from || contact.user_id !== ctx.from.id) {
      await ctx.reply(tr(lang, 'contact.own', { button: tr(lang, 'btn.contact') }), {
        reply_markup: contactRequestKeyboard(lang),
      });
      return;
    }
    const { account } = await linkAccount(
      ctx.org,
      {
        telegramUserId: ctx.from.id,
        chatId: ctx.chat.id,
        username: ctx.from.username,
        firstName: ctx.from.first_name,
        lastName: ctx.from.last_name,
      },
      normalizeLeadPhone(contact.phone_number),
      { fullName: state?.name, campaign: state?.payload, skipLead: Boolean(state?.pendingQr) }
    );
    clearOnboarding(ctx.from.id);
    ctx.account = account.lang === lang ? account : await prisma.telegramAccount.update({ where: { id: account.id }, data: { lang } });
    if (account.leadId) await prisma.lead.update({ where: { id: account.leadId }, data: { preferredLang: lang } }).catch(() => undefined);
    const role = account.role as BotRole;

    if (role !== 'LEAD') {
      await ctx.reply(welcomeText(ctx, role), { parse_mode: 'HTML', reply_markup: menuKeyboard(role) });
      const linked = await linkedProfileText(ctx);
      if (linked) await ctx.reply(linked, { parse_mode: 'HTML' });
      if (!state?.pendingQr) await offerCabinet(ctx, role);
      if (state?.pendingQr) await handleQrScan(ctx, state.pendingQr);
      return;
    }
    if (state?.pendingQr) {
      // Scanned an attendance QR but the phone is not a student's: no lead, just explain.
      await handleQrScan(ctx, state.pendingQr);
      return;
    }
    await ctx.reply(tr(lang, 'contact.ok'), { reply_markup: menuKeyboard('LEAD', lang) });
    // Came from a course page of the website: show that course with its «apply» button.
    if (!(state?.courseSlug && (await sendCourseCard(ctx, { slug: state.courseSlug })))) await sendCourseChoice(ctx);
    await offerCabinet(ctx, 'LEAD');
  });

  const showMenu = async (ctx: BotContext) => {
    if (!ctx.account) {
      await ctx.reply(ASK_CONTACT_TEXT, { reply_markup: contactRequestKeyboard() });
      return;
    }
    const role = ctx.account.role as BotRole;
    await ctx.reply(role === 'LEAD' ? tr(langOf(ctx), 'menu.choose') : `Menyu yangilandi. Rolingiz: <b>${ROLE_LABEL[role]}</b>`, {
      parse_mode: 'HTML',
      reply_markup: menuKeyboard(role, ctx.account.lang),
    });
    await offerCabinet(ctx, role);
  };
  bot.command('menu', showMenu);
  bot.hears([BTN.refresh, ...allLangs('btn.refresh')], showMenu);

  bot.hears([BTN.contact, ...allLangs('btn.info')], async (ctx) => {
    const org = await prisma.organization.findUnique({
      where: { id: ctx.org.id },
      select: { name: true, phone: true, address: true, telegram: true, instagram: true, website: true },
    });
    const lines = [`<b>${esc(org?.name ?? ctx.org.name)}</b>`];
    if (org?.phone) lines.push(`📞 ${esc(org.phone)}`);
    if (org?.address) lines.push(`📍 ${esc(org.address)}`);
    if (org?.telegram) lines.push(`✈️ ${esc(org.telegram)}`);
    if (org?.instagram) lines.push(`📷 ${esc(org.instagram)}`);
    if (org?.website) lines.push(`🌐 ${esc(org.website)}`);
    if (lines.length === 1) lines.push(tr(langOf(ctx), 'info.empty'));
    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML' });
  });

  bot.command('logout', async (ctx) => {
    clearOnboarding(ctx.from!.id);
    if (ctx.account) {
      await prisma.telegramAccount.delete({ where: { id: ctx.account.id } });
      ctx.account = undefined;
    }
    await ctx.reply("Hisobingiz botdan uzildi. Qayta ulanish uchun /start bosing.", {
      reply_markup: { remove_keyboard: true },
    });
  });
}
