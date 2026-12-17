import { InlineKeyboard, type Bot } from 'grammy';
import { formatCurrency } from '@edu-crm/shared';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { env } from '../config';
import { adminChatIds, broadcast, telegramSender } from '../notify';
import { formatInstantDate } from '../time';
import { createPaymentClaim, parseAmount, studentDebts } from '../payments/claim';

/** Student "I paid" flow (in memory): amount → receipt. */
type Flow = { stage: 'amount'; enrollmentId: string; debt: number } | { stage: 'receipt'; enrollmentId: string; amount: number };
const flows = new Map<number, Flow>();

const CLAIM_ERRORS: Record<string, string> = {
  not_found: "Bu kurs bo'yicha faol yozilish topilmadi.",
  no_debt: "Bu kurs bo'yicha qarzingiz yo'q. 👍",
  too_small: 'Summa juda kichik.',
  too_large: "Summa qarzdan katta bo'lishi mumkin emas.",
  pending_exists: "Bu kurs bo'yicha oldingi to'lovingiz hali tekshirilmoqda. Tasdiqlangach xabar beramiz.",
};

async function askAmount(ctx: BotContext, enrollmentId: string) {
  const debts = await studentDebts(ctx.org.id, ctx.account!.studentId!);
  const d = debts.find((x) => x.enrollmentId === enrollmentId);
  if (!d) {
    await ctx.reply(CLAIM_ERRORS.no_debt!);
    return;
  }
  flows.set(ctx.from!.id, { stage: 'amount', enrollmentId, debt: d.debt });
  await ctx.reply(
    `📘 <b>${esc(d.courseName)}</b>\n💰 Qarz: <b>${formatCurrency(d.debt, ctx.org.currency)}</b>\n\n` +
      "Qancha to'ladingiz? Summani raqam bilan yozing (masalan <code>500000</code>) yoki tugmani bosing. Bekor qilish: /cancel",
    {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text(`To'liq: ${formatCurrency(d.debt, ctx.org.currency)}`, `pay:full:${enrollmentId}`),
    }
  );
}

export function registerPayments(bot: Bot<BotContext>): void {
  const student = requireRole('STUDENT');

  bot.hears(BTN.payClaim, student, async (ctx) => {
    const debts = await studentDebts(ctx.org.id, ctx.account!.studentId!);
    if (debts.length === 0) {
      await ctx.reply("Sizda to'lanmagan qarz yo'q. 👍");
      return;
    }
    if (debts.length === 1) {
      await askAmount(ctx, debts[0]!.enrollmentId);
      return;
    }
    const kb = new InlineKeyboard();
    for (const d of debts) kb.text(`${d.courseName.slice(0, 30)} — ${formatCurrency(d.debt, ctx.org.currency)}`, `pay:e:${d.enrollmentId}`).row();
    await ctx.reply("Qaysi kurs uchun to'lov qildingiz?", { reply_markup: kb });
  });

  // From the menu list or from a payment reminder message.
  bot.callbackQuery(/^pay:e:(\w+)$/, student, async (ctx) => {
    await ctx.answerCallbackQuery();
    await askAmount(ctx, ctx.match[1]!);
  });

  bot.callbackQuery(/^pay:full:(\w+)$/, student, async (ctx) => {
    const flow = flows.get(ctx.from.id);
    await ctx.answerCallbackQuery();
    if (!flow || flow.stage !== 'amount' || flow.enrollmentId !== ctx.match[1]) return;
    flows.set(ctx.from.id, { stage: 'receipt', enrollmentId: flow.enrollmentId, amount: flow.debt });
    await ctx.reply("📎 Endi to'lov chekini yuboring: <b>rasm</b> (skrinshot) yoki <b>fayl</b> (PDF).", { parse_mode: 'HTML' });
  });

  bot.command('cancel', async (ctx, next) => {
    if (!flows.delete(ctx.from!.id)) return next();
    await ctx.reply('Bekor qilindi.');
  });

  bot.on(['message:text', 'message:photo', 'message:document'], async (ctx, next) => {
    const flow = flows.get(ctx.from.id);
    if (!flow || ctx.account?.role !== 'STUDENT') return next();

    if (flow.stage === 'amount') {
      if (!ctx.message.text) {
        await ctx.reply('Avval summani raqam bilan yozing.');
        return;
      }
      const amount = parseAmount(ctx.message.text);
      if (!amount) {
        await ctx.reply("Summani faqat raqam bilan yozing, masalan: 500000");
        return;
      }
      if (amount > flow.debt) {
        await ctx.reply(`${CLAIM_ERRORS.too_large} Qarz: ${formatCurrency(flow.debt, ctx.org.currency)}.`);
        return;
      }
      flows.set(ctx.from.id, { stage: 'receipt', enrollmentId: flow.enrollmentId, amount });
      await ctx.reply("📎 Endi to'lov chekini yuboring: <b>rasm</b> (skrinshot) yoki <b>fayl</b> (PDF).", { parse_mode: 'HTML' });
      return;
    }

    // stage: receipt
    const photo = ctx.message.photo?.[ctx.message.photo.length - 1];
    const doc = ctx.message.document;
    if (!photo && !doc) {
      await ctx.reply("Chekni rasm yoki fayl sifatida yuboring (yoki /cancel).");
      return;
    }
    const result = await createPaymentClaim({
      organizationId: ctx.org.id,
      studentId: ctx.account.studentId!,
      enrollmentId: flow.enrollmentId,
      amount: flow.amount,
      receiptFileId: photo ? photo.file_id : doc!.file_id,
      receiptFileType: photo ? 'photo' : 'document',
    });
    flows.delete(ctx.from.id);
    if (!result.ok) {
      await ctx.reply(CLAIM_ERRORS[result.reason] ?? 'Xato');
      return;
    }
    await ctx.reply(
      `✅ Qabul qilindi: <b>${formatCurrency(result.amount, ctx.org.currency)}</b> (${esc(result.courseName)}).\n` +
        'Administrator chekni tekshirib tasdiqlagach, shu yerga xabar keladi.',
      { parse_mode: 'HTML' }
    );
    // Telegram heads-up for admins linked to the bot (in-app notifications are created in claim.ts).
    const link = env.CRM_URL ? `\n🔗 ${esc(`${env.CRM_URL.replace(/\/+$/, '')}/payments/requests`)}` : '';
    await broadcast(
      telegramSender(ctx.api),
      await adminChatIds(ctx.org.id),
      `💳 <b>Tasdiqlash kerak</b>: ${esc(result.studentName)} — ${formatCurrency(result.amount, ctx.org.currency)} (${esc(result.courseName)})\n` +
        `📅 ${formatInstantDate(new Date(), ctx.org.timezone)} · CRM → To'lovlar → To'lov so'rovlari${link}`
    );
  });
}
