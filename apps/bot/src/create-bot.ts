import { Bot, GrammyError, HttpError } from 'grammy';
import { prisma, logger } from './db';
import { ASK_CONTACT_TEXT, type BotContext } from './context';
import { refreshAccount, type OrgInfo } from './identity';
import { contactRequestKeyboard, menuKeyboard, type BotRole } from './menu';
import { registerCommon } from './features/common';
import { registerLead } from './features/lead';
import { registerStudent } from './features/student';
import { registerMentor } from './features/mentor';
import { registerAdmin } from './features/admin';
import { botFeature } from './plan';
import { registerAttendance } from './features/attendance';
import { registerBroadcast, registerChannelTracking } from './features/broadcast';
import type { RateLimiter } from './broadcast/rate-limit';
import { registerMaterials } from './features/materials';
import { registerPayments } from './features/payments';
import { registerPaidChannelAdmin, registerPaidChannelUpdates } from './features/paid-channels';
import { registerWebLogin } from './features/web-login';
import { recordInboundMessage } from './conversation';
import { registerBusiness } from './features/business';
import { aiConfig, scheduleReply } from './ai/assistant';
import { tr } from './i18n';

/** Updates every centre bot listens to. */
export const ALLOWED_UPDATES = [
  'message',
  'callback_query',
  'my_chat_member',
  'chat_join_request',
  'chat_member',
  'business_connection',
  'business_message',
] as const;

/** One centre's bot: all handlers, bound to that centre via `getOrg`. */
export function createBot(
  token: string,
  getOrg: () => Promise<OrgInfo>,
  opts: { limiter: RateLimiter; onBroadcastQueued?: () => void; apiRoot?: string }
): Bot<BotContext> {
  const onBroadcastQueued = opts.onBroadcastQueued ?? (() => undefined);
  const bot = new Bot<BotContext>(token, opts.apiRoot ? { client: { apiRoot: opts.apiRoot } } : undefined);

  // Bot added to/removed from channels & groups → announcement targets.
  // Must run before the private-chat filter below.
  registerChannelTracking(bot, getOrg);
  // Paid channels: join requests + member joins/leaves (channel updates, also before the filter).
  registerPaidChannelUpdates(bot, getOrg, opts.limiter);

  // The centre's own account (Telegram Business) — not a chat with the bot, so before the filter.
  registerBusiness(bot, getOrg);

  // Private chats only; attach the organization and the linked CRM identity.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private') return;
    ctx.org = await getOrg();
    // Centre's tariff has no bot, or its access has ended.
    if (!(await botFeature(ctx.org.id))) {
      if (ctx.message) await ctx.reply("Bot hozircha faol emas. O'quv markazi bilan bog'laning.").catch(() => undefined);
      return;
    }
    if (ctx.from) {
      const account = await prisma.telegramAccount.findUnique({
        where: { organizationId_telegramUserId: { organizationId: ctx.org.id, telegramUserId: BigInt(ctx.from.id) } },
      });
      if (account) ctx.account = await refreshAccount(account);
    }
    await next();
  });

  registerCommon(bot);
  registerWebLogin(bot);
  registerLead(bot);
  registerStudent(bot);
  registerAttendance(bot);
  registerMentor(bot);
  registerAdmin(bot);
  // After all menu buttons, so a button press is never taken as announcement text
  // or as a lesson material.
  registerBroadcast(bot, onBroadcastQueued);
  registerMaterials(bot, { limiter: opts.limiter });
  registerPayments(bot);
  registerPaidChannelAdmin(bot, { limiter: opts.limiter });

  // Anything not handled above.
  bot.on('message', async (ctx) => {
    if (!ctx.account) {
      await ctx.reply(ASK_CONTACT_TEXT, { reply_markup: contactRequestKeyboard() });
      return;
    }
    const text = ctx.message.text?.trim();
    const role = ctx.account.role as BotRole;
    const lang = ctx.account.lang;
    if ((role === 'LEAD' || role === 'STUDENT') && !text?.startsWith('/')) {
      // Free message from a lead or student → CRM inbox (Xabarlar); staff answer from there.
      const stored = await recordInboundMessage(ctx);
      const leadId = role === 'LEAD' ? ctx.account.leadId : null;
      if (text && leadId) {
        // also kept in the lead's history, as before
        await prisma.leadActivity.create({ data: { organizationId: ctx.org.id, leadId, type: 'CLIENT', message: text.slice(0, 2000) } });
      }
      if (stored) {
        const delivered = () => ctx.reply(tr(lang, 'msg.delivered'), { reply_markup: menuKeyboard(role, lang) });
        const config = text ? await aiConfig(ctx.org.id) : null;
        if (!config) {
          await delivered();
          return;
        }
        scheduleReply({
          config,
          org: ctx.org,
          conversationId: stored,
          typing: () => ctx.replyWithChatAction('typing'),
          send: async (answer) => (await ctx.reply(answer, { reply_markup: menuKeyboard(role, lang) })).message_id,
          unavailable: delivered,
        });
        return;
      }
    }
    await ctx.reply(tr(lang, 'menu.choose'), { reply_markup: menuKeyboard(role, lang) });
  });
  bot.on('callback_query', (ctx) => ctx.answerCallbackQuery());

  bot.catch((err) => {
    const e = err.error;
    if (e instanceof GrammyError) {
      logger.error({ description: e.description, method: e.method }, 'Telegram API error');
    } else if (e instanceof HttpError) {
      logger.error({ err: e.message }, 'Could not reach Telegram');
    } else {
      logger.error({ err: e, updateId: err.ctx.update.update_id }, 'Unhandled bot error');
    }
  });

  return bot;
}
