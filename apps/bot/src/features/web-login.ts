import type { Bot } from 'grammy';
import { prisma } from '../db';
import type { BotContext } from '../context';

/**
 * "Sign in with Telegram" on the website: the API sends a message with
 * [✅ Ha, men] [❌ Yo'q] (callback data wl:a:<request id> / wl:d:<request id>).
 * Only the Telegram user the request was sent to can answer, and only once,
 * before it expires. The website then finishes the sign-in (apps/api auth.routes).
 */
export function registerWebLogin(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^wl:(a|d):([a-z0-9]{10,40})$/, async (ctx) => {
    const approve = ctx.match[1] === 'a';
    const id = ctx.match[2]!;
    const request = await prisma.telegramLoginRequest.findUnique({
      where: { id },
      select: { status: true, expiresAt: true, organizationId: true, telegramAccount: { select: { telegramUserId: true } } },
    });
    if (!request || request.organizationId !== ctx.org.id || request.telegramAccount.telegramUserId !== BigInt(ctx.from.id)) {
      await ctx.answerCallbackQuery({ text: "So'rov topilmadi." });
      return;
    }
    if (request.status !== 'PENDING') {
      await ctx.answerCallbackQuery({ text: "Bu so'rovga allaqachon javob berilgan." });
      await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
      return;
    }
    if (request.expiresAt.getTime() < Date.now()) {
      await ctx.answerCallbackQuery({ text: "So'rov muddati tugagan. Saytda qaytadan urinib ko'ring." });
      await ctx.editMessageText("⌛ So'rov muddati tugadi. Saytda qaytadan «Telegram orqali kirish» ni bosing.").catch(() => undefined);
      return;
    }
    const updated = await prisma.telegramLoginRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: approve ? 'APPROVED' : 'DENIED', decidedAt: new Date() },
    });
    if (updated.count === 0) {
      await ctx.answerCallbackQuery({ text: "Bu so'rovga allaqachon javob berilgan." });
      return;
    }
    await ctx.answerCallbackQuery({ text: approve ? 'Tasdiqlandi' : 'Rad etildi' });
    await ctx
      .editMessageText(
        approve
          ? '✅ Tasdiqlandi — saytga kirilmoqda. Sahifaga qayting.'
          : "❌ Rad etildi. Bu siz bo'lmagan bo'lsangiz, xavotir olmang — hisobingizga hech kim kira olmadi."
      )
      .catch(() => undefined);
  });
}
