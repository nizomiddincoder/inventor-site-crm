import crypto from 'node:crypto';
import type { BotContext } from '../context';
import { prisma, logger } from '../db';
import { LINKED_PHONE_PREFIX, refreshAccount } from '../identity';
import { esc, menuKeyboard, type BotRole } from '../menu';
import { normalizeLeadPhone } from '../leads';
import { phoneKey } from '../phone';
import { tr } from '../i18n';
import { langOf } from './lead';

/**
 * t.me/<bot>?start=link_<token> — a one-time link made in the CRM (student profile →
 * "Telegram havola"). Ties this Telegram account to the student without a phone match;
 * from then on the bot sends them reminders and surveys. Token: sha256 stored, 7 days, single use.
 */
export async function handleStudentLink(ctx: BotContext, token: string): Promise<void> {
  const lang = langOf(ctx);
  const row = await prisma.telegramLinkToken.findUnique({
    where: { tokenHash: crypto.createHash('sha256').update(token).digest('hex') },
    include: { student: { select: { id: true, fullName: true, phone: true, deletedAt: true, organizationId: true } } },
  });
  if (!row || row.usedAt || row.expiresAt < new Date() || row.organizationId !== ctx.org.id || row.student.deletedAt || !ctx.from) {
    await ctx.reply(tr(lang, 'link.bad'));
    return;
  }
  const student = row.student;
  const normalized = student.phone ? normalizeLeadPhone(student.phone) : null;
  // A real phone keeps the usual phone-based role check; without one the account follows the student row.
  const phone = normalized && phoneKey(normalized) ? normalized : `${LINKED_PHONE_PREFIX}${student.id}`;
  const data = {
    organizationId: ctx.org.id,
    chatId: BigInt(ctx.chat?.id ?? ctx.from.id),
    username: ctx.from.username ?? null,
    firstName: ctx.from.first_name,
    phone,
    role: 'STUDENT' as const,
    studentId: student.id,
    userId: null,
    teacherId: null,
    leadId: null,
  };
  const claimed = await prisma.telegramLinkToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count === 0) {
    await ctx.reply(tr(lang, 'link.bad'));
    return;
  }
  const account = await prisma.telegramAccount.upsert({
    where: { organizationId_telegramUserId: { organizationId: ctx.org.id, telegramUserId: BigInt(ctx.from.id) } },
    create: { telegramUserId: BigInt(ctx.from.id), ...data },
    update: data,
  });
  ctx.account = await refreshAccount(account);
  logger.info({ studentId: student.id }, 'student linked to Telegram by CRM link');
  await ctx.reply(tr(lang, 'link.ok', { name: esc(student.fullName) }), {
    parse_mode: 'HTML',
    reply_markup: menuKeyboard(ctx.account.role as BotRole, ctx.account.lang),
  });
}
