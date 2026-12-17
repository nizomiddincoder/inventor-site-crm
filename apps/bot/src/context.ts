import type { Context, MiddlewareFn } from 'grammy';
import type { TelegramAccount } from '@prisma/client';
import type { OrgInfo } from './identity';
import { contactRequestKeyboard, menuKeyboard, type BotRole } from './menu';

export interface BotContext extends Context {
  org: OrgInfo;
  /** Linked CRM identity; undefined until the user shares their phone. */
  account?: TelegramAccount;
}

export const ASK_CONTACT_TEXT =
  "Davom etish uchun telefon raqamingizni yuboring — pastdagi tugmani bosing. " +
  "Raqam orqali sizni o'quv markazi bazasidan topamiz.";

/** Lets the update through only for the given roles; otherwise explains why. */
export function requireRole(...roles: BotRole[]): MiddlewareFn<BotContext> {
  return async (ctx, next) => {
    if (!ctx.account) {
      await ctx.reply(ASK_CONTACT_TEXT, { reply_markup: contactRequestKeyboard() });
      return;
    }
    const role = ctx.account.role as BotRole;
    if (!roles.includes(role)) {
      await ctx.reply("Bu bo'lim sizning rolingiz uchun mavjud emas.", { reply_markup: menuKeyboard(role) });
      return;
    }
    await next();
  };
}
