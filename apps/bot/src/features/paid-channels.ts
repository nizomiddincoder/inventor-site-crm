import { InlineKeyboard, type Bot } from 'grammy';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { env } from '../config';
import { prisma, logger } from '../db';
import type { OrgInfo } from '../identity';
import type { RateLimiter } from '../broadcast/rate-limit';
import { formatInstantDate, formatInstantTime } from '../time';
import { telegramOps } from '../paid/ops';
import { claimSubscription, decideJoinRequest, isActive, isSubscriptionClaim, markMember, paidChannelByChat } from '../paid/service';
import { auditChannel, auditReportText, removeViolators } from '../paid/audit';

const siteButton = () => (env.PAID_CHANNEL_SITE_URL ? new InlineKeyboard().url("💳 Obuna sotib olish", env.PAID_CHANNEL_SITE_URL) : undefined);

/**
 * Channel-side updates (registered BEFORE the private-chat filter in index.ts):
 *  - chat_join_request → approve if the subscription is active, otherwise decline + explain in DM;
 *  - chat_member       → remember who joined/left (Telegram gives bots no member list).
 */
export function registerPaidChannelUpdates(bot: Bot<BotContext>, getOrg: () => Promise<OrgInfo>, limiter: RateLimiter): void {
  bot.on('chat_join_request', async (ctx) => {
    const req = ctx.chatJoinRequest;
    const channel = await paidChannelByChat(BigInt(req.chat.id));
    if (!channel) return; // not a paid channel — leave it to the channel admins
    const org = await getOrg();
    if (channel.organizationId !== org.id) return;
    const ops = telegramOps(ctx.api);
    const userId = BigInt(req.from.id);
    const decision = await decideJoinRequest(channel, userId);
    const dmChat = String(req.user_chat_id ?? req.from.id); // bots may message join requesters for 5 minutes
    await limiter.take();
    if (decision.approve) {
      await ops.approve(channel.chatId, userId);
      await markMember(channel.id, { id: userId, username: req.from.username ?? null, firstName: req.from.first_name }, 'MEMBER', 'join_request');
      const until = `${formatInstantDate(decision.sub.expiresAt, org.timezone)} ${formatInstantTime(decision.sub.expiresAt, org.timezone)}`;
      await ops.dm(dmChat, `✅ <b>${esc(channel.title)}</b> kanaliga qo'shildingiz. Obuna: ${until} gacha.`);
      logger.info({ channel: channel.title, user: req.from.id }, 'join request approved');
    } else {
      await ops.decline(channel.chatId, userId);
      const why = decision.sub
        ? `obunangiz ${formatInstantDate(decision.sub.expiresAt, org.timezone)} da tugagan`
        : 'faol obuna topilmadi';
      await ops.dm(
        dmChat,
        `❌ <b>${esc(channel.title)}</b>: so'rovingiz rad etildi — ${why}.\n\n` +
          "Obuna saytda sotib olinadi. To'lovdan keyin saytdagi «Telegram'ga ulash» havolasini oching, so'ng kanalga qayta so'rov yuboring.",
        siteButton()
      );
      logger.info({ channel: channel.title, user: req.from.id, hadSub: Boolean(decision.sub) }, 'join request declined');
    }
  });

  bot.on('chat_member', async (ctx) => {
    const upd = ctx.chatMember;
    const channel = await paidChannelByChat(BigInt(upd.chat.id));
    if (!channel) return;
    const user = upd.new_chat_member.user;
    if (user.is_bot) return;
    const s = upd.new_chat_member.status;
    const inChannel = s === 'member' || s === 'administrator' || s === 'creator' || (s === 'restricted' && upd.new_chat_member.is_member);
    await markMember(channel.id, { id: BigInt(user.id), username: user.username ?? null, firstName: user.first_name }, inChannel ? 'MEMBER' : 'LEFT', 'chat_member');
  });
}

/** /start cs_<code> — link the website subscription to this Telegram account. */
export async function handleSubscriptionClaim(ctx: BotContext, payload: string): Promise<void> {
  const res = await claimSubscription(payload, BigInt(ctx.from!.id));
  if (!res.ok) {
    await ctx.reply(
      res.reason === 'taken'
        ? "Bu obuna boshqa Telegram akkauntiga ulangan. Xato bo'lsa, administratorga murojaat qiling."
        : "Havola noto'g'ri yoki eskirgan. Saytdagi havolani qayta oching."
    );
    return;
  }
  const tz = ctx.org.timezone;
  const until = `${formatInstantDate(res.sub.expiresAt, tz)} ${formatInstantTime(res.sub.expiresAt, tz)}`;
  if (!isActive(res.sub)) {
    await ctx.reply(`⌛ <b>${esc(res.channel.title)}</b> obunangiz ${until} da tugagan. Uzaytirish saytda.`, {
      parse_mode: 'HTML',
      reply_markup: siteButton(),
    });
    return;
  }
  const kb = res.channel.inviteLink ? new InlineKeyboard().url('➡️ Kanalga kirish', res.channel.inviteLink) : undefined;
  await ctx.reply(
    `✅ <b>${esc(res.channel.title)}</b> obunasi akkauntingizga ulandi — ${until} gacha.\n\n` +
      "Pastdagi tugma orqali kanalga <b>qo'shilish so'rovini</b> yuboring — bot uni darhol tasdiqlaydi.",
    { parse_mode: 'HTML', reply_markup: kb }
  );
}

export { isSubscriptionClaim };

/** Admin menu: «💎 Pulli kanallar». */
export function registerPaidChannelAdmin(bot: Bot<BotContext>, deps: { limiter: RateLimiter }): void {
  const admin = requireRole('ADMIN');

  const showList = async (ctx: BotContext) => {
    const channels = await prisma.paidChannel.findMany({ where: { organizationId: ctx.org.id }, orderBy: { title: 'asc' } });
    const now = new Date();
    const kb = new InlineKeyboard();
    const lines = ['💎 <b>Pulli kanallar</b>'];
    for (const c of channels) {
      const [active, members] = await Promise.all([
        prisma.channelSubscription.count({ where: { paidChannelId: c.id, expiresAt: { gt: now }, telegramUserId: { not: null } } }),
        prisma.channelMember.count({ where: { paidChannelId: c.id, status: 'MEMBER' } }),
      ]);
      lines.push(`\n${c.active ? '🟢' : '⏸'} <b>${esc(c.title)}</b>\n   Faol obunachilar: ${active} · kuzatilayotgan a'zolar: ${members}\n   ID (sayt uchun): <code>${c.id}</code>`);
      kb.text(`🔍 ${c.title.slice(0, 20)}`, `pc:audit:${c.id}`).text('🔗 Havola', `pc:link:${c.id}`).row();
    }
    if (!channels.length) lines.push("\nHali pulli kanal yo'q.");
    kb.text("➕ Kanalni pulli qilish", 'pc:new');
    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb });
  };
  bot.hears(BTN.paidChannels, admin, showList);

  bot.callbackQuery('pc:new', admin, async (ctx) => {
    await ctx.answerCallbackQuery();
    const paidChats = (await prisma.paidChannel.findMany({ where: { organizationId: ctx.org.id }, select: { chatId: true } })).map((p) => p.chatId.toString());
    const candidates = (await prisma.broadcastChannel.findMany({ where: { organizationId: ctx.org.id, active: true }, orderBy: { title: 'asc' } }))
      .filter((c) => !paidChats.includes(c.chatId.toString()));
    if (!candidates.length) {
      await ctx.reply("Avval botni kanalga <b>admin</b> qilib qo'shing («Foydalanuvchilarni qo'shish» va «Bloklash» huquqlari bilan) — kanal shu ro'yxatda paydo bo'ladi.", { parse_mode: 'HTML' });
      return;
    }
    const kb = new InlineKeyboard();
    for (const c of candidates) kb.text(c.title.slice(0, 40), `pc:add:${c.id}`).row();
    await ctx.reply('Qaysi kanal pulli bo\'lsin?', { reply_markup: kb });
  });

  bot.callbackQuery(/^pc:add:(\w+)$/, admin, async (ctx) => {
    const bc = await prisma.broadcastChannel.findFirst({ where: { id: ctx.match[1]!, organizationId: ctx.org.id, active: true } });
    if (!bc) return ctx.answerCallbackQuery({ text: 'Kanal topilmadi' });
    // The bot needs: invite users (approve join requests, create links) + restrict members (remove expired).
    const me = await ctx.api.getChatMember(Number(bc.chatId), ctx.me.id).catch(() => null);
    const canInvite = me?.status === 'administrator' && me.can_invite_users;
    const canBan = me?.status === 'administrator' && me.can_restrict_members;
    if (!canInvite || !canBan) {
      await ctx.answerCallbackQuery({
        text: "Botga kanalda «Foydalanuvchilarni qo'shish» va «Foydalanuvchilarni bloklash» huquqlarini bering, so'ng qayta urinib ko'ring.",
        show_alert: true,
      });
      return;
    }
    const link = await ctx.api.createChatInviteLink(Number(bc.chatId), { creates_join_request: true, name: 'Obunachilar (bot tasdiqlaydi)' });
    const paid = await prisma.paidChannel.upsert({
      where: { chatId: bc.chatId },
      create: { organizationId: ctx.org.id, chatId: bc.chatId, title: bc.title, inviteLink: link.invite_link, createdByUserId: ctx.account!.userId },
      update: { active: true, title: bc.title, inviteLink: link.invite_link },
    });
    const chat = await ctx.api.getChat(Number(bc.chatId)).catch(() => null);
    const publicWarning = chat && 'username' in chat && chat.username
      ? `\n\n⚠️ Kanal <b>ochiq</b> (@${esc(chat.username)}) — har kim so'rovsiz kira oladi. Kanalni <b>yopiq</b> (private) qiling.`
      : '';
    await ctx.answerCallbackQuery({ text: 'Tayyor' });
    await ctx.reply(
      `💎 <b>${esc(paid.title)}</b> endi pulli.\n\n` +
        `Kirish havolasi (faqat so'rov orqali): ${esc(link.invite_link)}\n` +
        `Sayt uchun kanal ID: <code>${paid.id}</code>\n\n` +
        "Keyingi qadamlar:\n" +
        "1. Kanal sozlamalarida eski taklif havolalarini bekor qiling (bot ularni ko'ra olmaydi).\n" +
        "2. Saytga yuqoridagi havola va ID ni bering (PAID-CHANNEL.md).\n" +
        "3. Kanalda hozir turganlarni bot tanimaydi — kunlik hisobotda «noma'lum» deb ko'rsatiladi." +
        publicWarning,
      { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('🔒 Asosiy havolani yangilash', `pc:revoke:${paid.id}`) }
    );
  });

  bot.callbackQuery(/^pc:revoke:(\w+)$/, admin, async (ctx) => {
    const channel = await prisma.paidChannel.findFirst({ where: { id: ctx.match[1]!, organizationId: ctx.org.id } });
    if (!channel) return ctx.answerCallbackQuery();
    // exportChatInviteLink replaces (revokes) the channel's primary invite link.
    await ctx.api.exportChatInviteLink(Number(channel.chatId)).catch(() => undefined);
    await ctx.answerCallbackQuery({ text: "Asosiy havola yangilandi — eskisi endi ishlamaydi", show_alert: true });
  });

  bot.callbackQuery(/^pc:link:(\w+)$/, admin, async (ctx) => {
    const channel = await prisma.paidChannel.findFirst({ where: { id: ctx.match[1]!, organizationId: ctx.org.id } });
    await ctx.answerCallbackQuery();
    if (!channel) return;
    await ctx.reply(`🔗 <b>${esc(channel.title)}</b>\n${esc(channel.inviteLink ?? '—')}\nID: <code>${channel.id}</code>`, { parse_mode: 'HTML' });
  });

  bot.callbackQuery(/^pc:audit:(\w+)$/, admin, async (ctx) => {
    const channel = await prisma.paidChannel.findFirst({ where: { id: ctx.match[1]!, organizationId: ctx.org.id } });
    if (!channel) return ctx.answerCallbackQuery();
    await ctx.answerCallbackQuery({ text: 'Tekshirilmoqda…' });
    const report = await auditChannel(channel, telegramOps(ctx.api), deps.limiter);
    const kb = report.violators.length ? new InlineKeyboard().text(`🚫 ${report.violators.length} tasini chiqarish`, `pc:kick:${channel.id}`) : undefined;
    await ctx.reply(auditReportText(report, ctx.org.timezone), { parse_mode: 'HTML', reply_markup: kb });
  });

  bot.callbackQuery(/^pc:kick:(\w+)$/, admin, async (ctx) => {
    const channel = await prisma.paidChannel.findFirst({ where: { id: ctx.match[1]!, organizationId: ctx.org.id } });
    if (!channel) return ctx.answerCallbackQuery();
    await ctx.answerCallbackQuery({ text: 'Chiqarilmoqda…' });
    const removed = await removeViolators(channel, telegramOps(ctx.api), deps.limiter);
    await ctx.reply(`🚫 <b>${esc(channel.title)}</b>: ${removed} ta obunasiz a'zo chiqarildi.`, { parse_mode: 'HTML' });
    await prisma.activityLog
      .create({
        data: { organizationId: ctx.org.id, userId: ctx.account!.userId, action: 'paid_channel.removed_unpaid', entityType: 'PaidChannel', entityId: channel.id, meta: { removed } },
      })
      .catch(() => undefined);
  });
}
