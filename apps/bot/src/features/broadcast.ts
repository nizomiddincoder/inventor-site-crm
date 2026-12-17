import { InlineKeyboard, type Bot } from 'grammy';
import type { Broadcast } from '@prisma/client';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { prisma, logger } from '../db';
import { refreshAccount, type OrgInfo } from '../identity';
import { contentFromMessage, sendContent } from '../broadcast/content';
import {
  EMPTY_AUDIENCE,
  isAudienceEmpty,
  parseAudience,
  resolveAudience,
  toggleAudience,
  type Audience,
} from '../broadcast/audience';
import { contentOf, startBroadcast, type DeliveryStats } from '../broadcast/worker';
import { parseScheduleInput } from '../broadcast/schedule-time';
import { formatInstantDate, formatInstantTime, zonedInstant, calendarDay } from '../time';

/** Admin flow state (in memory): waiting for the content, or for a typed send time. */
type FlowState = { stage: 'content' } | { stage: 'time'; broadcastId: string };
const flows = new Map<number, FlowState>();

/** Leave the announcement flow (e.g. when the admin starts another flow). */
export function cancelBroadcastFlow(userId: number): void {
  flows.delete(userId);
}

const MAX_GROUPS = 24;
const MAX_CHANNELS = 20;

const STATUS_UZ: Record<string, string> = {
  DRAFT: '📝 Qoralama',
  SCHEDULED: '🕒 Rejalashtirilgan',
  SENDING: '📤 Yuborilmoqda',
  COMPLETED: '✅ Yakunlangan',
  CANCELLED: '🚫 Bekor qilingan',
};

const REASON_UZ: Record<string, string> = {
  blocked: 'botni bloklagan / chiqib ketgan',
  not_found: 'chat topilmadi',
  rate_limited: 'Telegram limiti',
  network: 'tarmoq xatosi',
  error: 'boshqa xato',
};

/** Final delivery report sent to the admin (used by the worker). */
export function reportText(b: Broadcast, s: DeliveryStats, timeZone: string): string {
  const reasons = Object.entries(s.failedByReason)
    .map(([k, n]) => `   • ${REASON_UZ[k] ?? k}: ${n}`)
    .join('\n');
  return [
    `📊 <b>E'lon yakunlandi</b> (${formatInstantDate(b.createdAt, timeZone)} ${formatInstantTime(b.createdAt, timeZone)})`,
    `👥 Jami: ${s.total}`,
    `✅ Yetkazildi: <b>${s.sent}</b>`,
    `❌ Xato: <b>${s.failed}</b>${reasons ? `\n${reasons}` : ''}`,
    `⏱ Davomiyligi: ${s.durationSec} s`,
  ].join('\n');
}

async function loadDraft(ctx: BotContext, id: string): Promise<Broadcast | null> {
  return prisma.broadcast.findFirst({ where: { id, organizationId: ctx.org.id } });
}

async function audienceKeyboard(ctx: BotContext, b: Broadcast) {
  const a = parseAudience(b.audience);
  const [groups, channels] = await Promise.all([
    prisma.group.findMany({
      where: { organizationId: ctx.org.id, deletedAt: null, status: { in: ['RECRUITING', 'ACTIVE'] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: MAX_GROUPS,
    }),
    prisma.broadcastChannel.findMany({
      where: { organizationId: ctx.org.id, active: true },
      select: { id: true, title: true, type: true },
      orderBy: { title: 'asc' },
      take: MAX_CHANNELS,
    }),
  ]);
  const box = (on: boolean) => (on ? '☑️' : '⬜');
  const kb = new InlineKeyboard();
  kb.text(`${box(a.allStudents)} Barcha o'quvchilar`, `bc:t:${b.id}:all`).row();
  groups.forEach((g, i) => {
    kb.text(`${box(a.groupIds.includes(g.id))} 👥 ${g.name.slice(0, 28)}`, `bc:t:${b.id}:g:${g.id}`);
    if (i % 2 === 1) kb.row();
  });
  if (groups.length % 2 === 1) kb.row();
  for (const c of channels) {
    const icon = c.type === 'channel' ? '📢' : '💬';
    kb.text(`${box(a.channelIds.includes(c.id))} ${icon} ${c.title.slice(0, 40)}`, `bc:t:${b.id}:c:${c.id}`).row();
  }
  kb.text('➡️ Davom etish', `bc:n:${b.id}`).text('❌ Bekor qilish', `bc:x:${b.id}`);
  const hint = channels.length
    ? ''
    : "\n\nKanal yoki guruhga yuborish uchun: botni o'sha kanalga <b>admin</b> qilib qo'shing — u shu ro'yxatda paydo bo'ladi.";
  return {
    text: `👥 <b>Auditoriyani tanlang</b> (bir nechtasini tanlash mumkin):${hint}`,
    keyboard: kb,
  };
}

async function audienceSummary(ctx: BotContext, a: Audience): Promise<{ students: number; channels: number; text: string }> {
  const targets = await resolveAudience(ctx.org.id, a);
  const students = targets.filter((t) => t.kind === 'STUDENT').length;
  const channels = targets.filter((t) => t.kind === 'CHANNEL').length;
  const parts: string[] = [];
  if (a.allStudents) parts.push("barcha o'quvchilar");
  if (a.groupIds.length) parts.push(`${a.groupIds.length} ta guruh`);
  if (a.channelIds.length) parts.push(`${a.channelIds.length} ta kanal/guruh chati`);
  return {
    students,
    channels,
    text:
      `📋 Tanlangan: ${parts.join(', ') || '—'}\n` +
      `📨 Qabul qiluvchilar: <b>${students + channels}</b> (o'quvchilar: ${students}, kanallar: ${channels})\n` +
      "ℹ️ Faqat botga ulangan o'quvchilarga yuboriladi.",
  };
}

async function showSummary(ctx: BotContext, b: Broadcast) {
  const a = parseAudience(b.audience);
  const sum = await audienceSummary(ctx, a);
  const kb = new InlineKeyboard()
    .text('🚀 Yuborish', `bc:s:${b.id}`)
    .text('🕒 Rejalashtirish', `bc:p:${b.id}`)
    .row()
    .text('⬅️ Orqaga', `bc:b:${b.id}`)
    .text('❌ Bekor qilish', `bc:x:${b.id}`);
  await ctx.editMessageText(`${sum.text}\n\nYuborilsinmi?`, { parse_mode: 'HTML', reply_markup: kb }).catch(() => undefined);
}

async function schedule(ctx: BotContext, b: Broadcast, at: Date) {
  await prisma.broadcast.update({ where: { id: b.id }, data: { status: 'SCHEDULED', scheduledAt: at } });
  const when = `${formatInstantDate(at, ctx.org.timezone)} ${formatInstantTime(at, ctx.org.timezone)}`;
  const kb = new InlineKeyboard().text('🚫 Rejani bekor qilish', `bc:x:${b.id}`);
  const text = `🕒 E'lon rejalashtirildi: <b>${when}</b>\nVaqti kelganda yuboriladi, so'ng statistika keladi.`;
  if (ctx.callbackQuery) await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb }).catch(() => undefined);
  else await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
}

/** Bot added to / removed from a channel or group (registered BEFORE the private-chat filter). */
export function registerChannelTracking(bot: Bot<BotContext>, getOrg: () => Promise<OrgInfo>): void {
  bot.on('my_chat_member', async (ctx, next) => {
    const chat = ctx.chat;
    if (chat.type === 'private') return next();
    const upd = ctx.myChatMember;
    const member = upd.new_chat_member;
    const canPost =
      member.status === 'administrator'
        ? chat.type !== 'channel' || member.can_post_messages !== false
        : member.status === 'member' && chat.type !== 'channel';
    const org = await getOrg();
    const chatId = BigInt(chat.id);
    const title = ('title' in chat && chat.title) || 'Chat';

    if (!canPost) {
      await prisma.broadcastChannel.updateMany({ where: { chatId }, data: { active: false } });
      logger.info({ chatId: String(chatId), status: member.status }, 'broadcast channel deactivated');
      return;
    }

    // Only a CRM admin linked to the bot may register a channel — otherwise anyone
    // could add the bot to their own channel and make it appear in the admin list.
    const account = await prisma.telegramAccount.findUnique({
      where: { organizationId_telegramUserId: { organizationId: org.id, telegramUserId: BigInt(upd.from.id) } },
    });
    const fresh = account ? await refreshAccount(account) : null;
    if (!fresh || fresh.role !== 'ADMIN') {
      logger.warn({ chatId: String(chatId), by: upd.from.id }, 'bot added to a chat by a non-admin — ignored');
      return;
    }
    await prisma.broadcastChannel.upsert({
      where: { chatId },
      create: { organizationId: org.id, chatId, title, type: chat.type, active: true, addedByUserId: fresh.userId },
      update: { organizationId: org.id, title, type: chat.type, active: true, addedByUserId: fresh.userId },
    });
    await ctx.api
      .sendMessage(String(fresh.chatId), `✅ «${esc(title)}» e'lonlar uchun kanallar ro'yxatiga qo'shildi.`, { parse_mode: 'HTML' })
      .catch(() => undefined);
  });
}

export function registerBroadcast(bot: Bot<BotContext>, onQueued: () => void): void {
  const admin = requireRole('ADMIN');

  bot.hears(BTN.broadcast, admin, async (ctx) => {
    flows.set(ctx.from!.id, { stage: 'content' });
    await ctx.reply(
      "📣 E'lon uchun <b>matn</b>, <b>rasm</b> yoki <b>video</b> yuboring (izoh bilan bo'lishi mumkin).\n" +
        'Formatlash (qalin, kursiv, havola) saqlanadi. Bekor qilish: /cancel',
      { parse_mode: 'HTML' }
    );
  });

  bot.command('cancel', async (ctx, next) => {
    if (!flows.delete(ctx.from!.id)) return next();
    await ctx.reply('Bekor qilindi.');
  });

  // Step 1: content (text / photo / video) while the admin is in the flow.
  bot.on(['message:text', 'message:photo', 'message:video'], async (ctx, next) => {
    const state = flows.get(ctx.from.id);
    if (!state || ctx.account?.role !== 'ADMIN') return next();

    if (state.stage === 'time') {
      if (!ctx.message.text) return next();
      const b = await loadDraft(ctx, state.broadcastId);
      if (!b || b.status !== 'DRAFT') {
        flows.delete(ctx.from.id);
        return next();
      }
      const parsed = parseScheduleInput(ctx.message.text, ctx.org.timezone);
      if (!parsed.ok) {
        await ctx.reply(`⚠️ ${parsed.error}`);
        return;
      }
      flows.delete(ctx.from.id);
      await schedule(ctx, b, parsed.at);
      return;
    }

    const content = contentFromMessage(ctx.message);
    if (!content) {
      await ctx.reply("Faqat matn, rasm yoki video yuboring (yoki /cancel).");
      return;
    }
    flows.delete(ctx.from.id);
    const b = await prisma.broadcast.create({
      data: {
        organizationId: ctx.org.id,
        createdByUserId: ctx.account.userId,
        adminChatId: BigInt(ctx.chat.id),
        contentType: content.type,
        text: content.text ?? null,
        entities: content.entities ? (content.entities as object) : undefined,
        fileId: content.fileId ?? null,
        audience: EMPTY_AUDIENCE as object,
      },
    });
    // Step 2: preview — exactly what recipients will get.
    await ctx.reply("👁 <b>Oldindan ko'rinish</b> — qabul qiluvchilar aynan shuni ko'radi:", { parse_mode: 'HTML' });
    await sendContent(ctx.api, ctx.chat.id, content);
    // Step 3: audience.
    const view = await audienceKeyboard(ctx, b);
    await ctx.reply(view.text, { parse_mode: 'HTML', reply_markup: view.keyboard });
  });

  // Toggle audience items (multi-select).
  bot.callbackQuery(/^bc:t:(\w+):(all|g:\w+|c:\w+)$/, admin, async (ctx) => {
    const b = await loadDraft(ctx, ctx.match[1]!);
    if (!b || b.status !== 'DRAFT') {
      await ctx.answerCallbackQuery({ text: "E'lon allaqachon yuborilgan yoki bekor qilingan" });
      return;
    }
    const item = ctx.match[2]!;
    const a = toggleAudience(
      parseAudience(b.audience),
      item === 'all' ? { kind: 'all' } : { kind: item.startsWith('g:') ? 'group' : 'channel', id: item.slice(2) }
    );
    const updated = await prisma.broadcast.update({ where: { id: b.id }, data: { audience: a as object } });
    await ctx.answerCallbackQuery();
    const view = await audienceKeyboard(ctx, updated);
    await ctx.editMessageReplyMarkup({ reply_markup: view.keyboard }).catch(() => undefined);
  });

  // Next → summary with Send / Schedule.
  bot.callbackQuery(/^bc:n:(\w+)$/, admin, async (ctx) => {
    const b = await loadDraft(ctx, ctx.match[1]!);
    if (!b || b.status !== 'DRAFT') {
      await ctx.answerCallbackQuery({ text: "E'lon topilmadi" });
      return;
    }
    if (isAudienceEmpty(parseAudience(b.audience))) {
      await ctx.answerCallbackQuery({ text: 'Avval auditoriyani tanlang', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    await showSummary(ctx, b);
  });

  bot.callbackQuery(/^bc:b:(\w+)$/, admin, async (ctx) => {
    const b = await loadDraft(ctx, ctx.match[1]!);
    await ctx.answerCallbackQuery();
    if (!b || b.status !== 'DRAFT') return;
    const view = await audienceKeyboard(ctx, b);
    await ctx.editMessageText(view.text, { parse_mode: 'HTML', reply_markup: view.keyboard }).catch(() => undefined);
  });

  // Send now.
  bot.callbackQuery(/^bc:s:(\w+)$/, admin, async (ctx) => {
    const b = await loadDraft(ctx, ctx.match[1]!);
    if (!b || b.status !== 'DRAFT') {
      await ctx.answerCallbackQuery({ text: "E'lon allaqachon yuborilgan yoki bekor qilingan" });
      return;
    }
    const n = await startBroadcast(b.id);
    if (n === 0) {
      await ctx.answerCallbackQuery({ text: "Qabul qiluvchi yo'q (o'quvchilar botga ulanmagan?)", show_alert: true });
      return;
    }
    onQueued();
    await ctx.answerCallbackQuery({ text: 'Yuborish boshlandi' });
    const etaSec = Math.ceil(n / 25);
    await ctx
      .editMessageText(
        `🚀 Yuborish boshlandi: <b>${n}</b> ta qabul qiluvchi (taxminan ${etaSec} s).\nYakunlangach statistika keladi. Holat: /elonlar`,
        { parse_mode: 'HTML' }
      )
      .catch(() => undefined);
    await prisma.activityLog
      .create({
        data: {
          organizationId: ctx.org.id,
          userId: ctx.account!.userId,
          action: 'broadcast.sent',
          entityType: 'Broadcast',
          entityId: b.id,
          meta: { recipients: n, via: 'telegram-bot' },
        },
      })
      .catch(() => undefined);
  });

  // Schedule: quick options or a typed time.
  bot.callbackQuery(/^bc:p:(\w+)$/, admin, async (ctx) => {
    const b = await loadDraft(ctx, ctx.match[1]!);
    await ctx.answerCallbackQuery();
    if (!b || b.status !== 'DRAFT') return;
    const kb = new InlineKeyboard()
      .text('⏱ 1 soatdan keyin', `bc:ph:${b.id}`)
      .text('🌅 Ertaga 09:00', `bc:pt:${b.id}`)
      .row()
      .text('✍️ Boshqa vaqt', `bc:pc:${b.id}`)
      .text('⬅️ Orqaga', `bc:n:${b.id}`);
    await ctx.editMessageText('🕒 Qachon yuborilsin?', { reply_markup: kb }).catch(() => undefined);
  });

  bot.callbackQuery(/^bc:(ph|pt|pc):(\w+)$/, admin, async (ctx) => {
    const [, kind, id] = ctx.match as unknown as [string, string, string];
    const b = await loadDraft(ctx, id);
    await ctx.answerCallbackQuery();
    if (!b || b.status !== 'DRAFT') return;
    if (kind === 'pc') {
      flows.set(ctx.from.id, { stage: 'time', broadcastId: b.id });
      await ctx
        .editMessageText(
          `✍️ Vaqtni yozing (${esc(ctx.org.timezone)}):\n<code>18:30</code> — bugun\n<code>15.10 18:30</code> — sana bilan\nBekor qilish: /cancel`,
          { parse_mode: 'HTML' }
        )
        .catch(() => undefined);
      return;
    }
    const at =
      kind === 'ph'
        ? new Date(Date.now() + 60 * 60_000)
        : zonedInstant(calendarDay(ctx.org.timezone, 1), '09:00', ctx.org.timezone);
    await schedule(ctx, b, at);
  });

  // Cancel a draft, a scheduled one, or stop one that is sending.
  bot.callbackQuery(/^bc:x:(\w+)$/, admin, async (ctx) => {
    const b = await loadDraft(ctx, ctx.match[1]!);
    if (!b) {
      await ctx.answerCallbackQuery();
      return;
    }
    const res = await prisma.broadcast.updateMany({
      where: { id: b.id, status: { in: ['DRAFT', 'SCHEDULED', 'SENDING'] } },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
    flows.delete(ctx.from.id);
    await ctx.answerCallbackQuery({ text: res.count ? 'Bekor qilindi' : 'Allaqachon yakunlangan' });
    if (res.count) await ctx.editMessageText("🚫 E'lon bekor qilindi.").catch(() => undefined);
  });

  // List of recent announcements with live counters.
  const list = async (ctx: BotContext) => {
    const items = await prisma.broadcast.findMany({
      where: { organizationId: ctx.org.id, status: { not: 'DRAFT' } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    if (items.length === 0) {
      await ctx.reply("Hali e'lon yuborilmagan.");
      return;
    }
    const kb = new InlineKeyboard();
    const lines = items.map((b, i) => {
      const preview = (b.text ?? (b.contentType === 'PHOTO' ? '[rasm]' : '[video]')).replace(/\s+/g, ' ').slice(0, 40);
      const when =
        b.status === 'SCHEDULED' && b.scheduledAt
          ? ` → ${formatInstantDate(b.scheduledAt, ctx.org.timezone)} ${formatInstantTime(b.scheduledAt, ctx.org.timezone)}`
          : '';
      if (b.status === 'SCHEDULED' || b.status === 'SENDING') kb.text(`🚫 #${i + 1} ni bekor qilish`, `bc:x:${b.id}`).row();
      return (
        `${i + 1}. ${STATUS_UZ[b.status] ?? b.status}${when}\n   «${esc(preview)}»\n` +
        `   ✅ ${b.sentCount} · ❌ ${b.failedCount} · jami ${b.totalCount}`
      );
    });
    await ctx.reply(`<b>So'nggi e'lonlar</b>\n\n${lines.join('\n\n')}`, { parse_mode: 'HTML', reply_markup: kb });
  };
  bot.command('elonlar', admin, list);
  bot.hears(BTN.broadcasts, admin, list);
}

export { contentOf };
