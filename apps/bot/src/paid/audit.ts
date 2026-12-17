import { InlineKeyboard } from 'grammy';
import { Prisma, type PaidChannel } from '@prisma/client';
import { calendarDay } from '@edu-crm/shared';
import { prisma, logger } from '../db';
import { esc } from '../menu';
import type { RateLimiter } from '../broadcast/rate-limit';
import { formatInstantDate } from '../time';
import { hhmmToMinutes, localMinutes } from '../payments/schedule';
import { markMember, membersWithoutSubscription } from './service';
import type { PaidChannelOps } from './ops';

/**
 * Daily channel check. Telegram does NOT let bots list channel members, so we
 * verify every member the bot has seen (join requests + chat_member updates):
 * still in the channel? still subscribed? Members who joined before the bot
 * became admin are invisible — reported as an "unknown" count
 * (getChatMemberCount − known members − admins).
 */
export interface AuditReport {
  channel: Pick<PaidChannel, 'id' | 'title'>;
  totalMembers: number | null;
  admins: number;
  knownMembers: number;
  activeSubscribers: number;
  violators: { telegramUserId: bigint; name: string; expiredAt: Date | null }[];
  unknown: number | null;
}

export async function auditChannel(
  channel: PaidChannel,
  ops: PaidChannelOps,
  limiter: RateLimiter,
  now = new Date()
): Promise<AuditReport> {
  const admins = await ops.adminIds(channel.chatId).catch(() => [] as bigint[]);
  const adminSet = new Set(admins.map(String));

  // 1) Refresh the state of every member we believe is in the channel.
  const known = await prisma.channelMember.findMany({ where: { paidChannelId: channel.id, status: 'MEMBER' } });
  for (const m of known) {
    if (adminSet.has(m.telegramUserId.toString())) continue;
    await limiter.take();
    const state = await ops.memberState(channel.chatId, m.telegramUserId);
    if (state === 'left') await markMember(channel.id, { id: m.telegramUserId }, 'LEFT', 'audit', now);
    else if (state === 'member') {
      await prisma.channelMember.update({ where: { id: m.id }, data: { lastCheckedAt: now } });
    }
  }

  // 2) Members without an active subscription (admins never count).
  const violators = (await membersWithoutSubscription(channel.id, now))
    .filter((v) => !adminSet.has(v.member.telegramUserId.toString()))
    .map((v) => ({
      telegramUserId: v.member.telegramUserId,
      name: [v.member.firstName, v.member.username ? `@${v.member.username}` : null].filter(Boolean).join(' ') || `id ${v.member.telegramUserId}`,
      expiredAt: v.expiresAt,
    }));

  const knownMembers = await prisma.channelMember.count({ where: { paidChannelId: channel.id, status: 'MEMBER' } });
  const activeSubscribers = await prisma.channelSubscription.count({
    where: { paidChannelId: channel.id, expiresAt: { gt: now }, telegramUserId: { not: null } },
  });
  const totalMembers = await ops.memberCount(channel.chatId).catch(() => null);
  const knownNonAdmin = (await prisma.channelMember.findMany({ where: { paidChannelId: channel.id, status: 'MEMBER' }, select: { telegramUserId: true } }))
    .filter((m) => !adminSet.has(m.telegramUserId.toString())).length;
  return {
    channel,
    totalMembers,
    admins: admins.length,
    knownMembers,
    activeSubscribers,
    violators,
    unknown: totalMembers === null ? null : Math.max(0, totalMembers - admins.length - knownNonAdmin),
  };
}

export function auditReportText(r: AuditReport, timeZone: string): string {
  const lines = [
    `🔍 <b>${esc(r.channel.title)}</b> — kunlik tekshiruv`,
    `👥 Kanalda: ${r.totalMembers ?? '?'} (adminlar: ${r.admins})`,
    `✅ Faol obunachilar: ${r.activeSubscribers}`,
    `👀 Bot kuzatayotgan a'zolar: ${r.knownMembers}`,
  ];
  if (r.violators.length) {
    lines.push('', `🚫 <b>Obunasiz kanalda turganlar (${r.violators.length}):</b>`);
    for (const v of r.violators.slice(0, 40)) {
      lines.push(`• ${esc(v.name)} — ${v.expiredAt ? `obuna tugagan ${formatInstantDate(v.expiredAt, timeZone)}` : "obuna yo'q"}`);
    }
    if (r.violators.length > 40) lines.push(`… va yana ${r.violators.length - 40} ta`);
  } else {
    lines.push('', "✅ Obunasiz a'zo topilmadi.");
  }
  if (r.unknown) {
    lines.push(
      '',
      `❔ Noma'lum a'zolar: ${r.unknown} — bot ularni ko'rmaydi (bot admin bo'lishidan oldin qo'shilgan yoki boshqa havola orqali). ` +
        "Telegram botlarga a'zolar ro'yxatini bermaydi; ularni kanal sozlamalaridan qo'lda tekshiring."
    );
  }
  return lines.join('\n').slice(0, 4000);
}

/** Once a day at PAID_CHANNEL_AUDIT_TIME (org timezone), per channel (JobRun key), report to org admins. */
export async function runDailyAudit(
  org: { id: string; timezone: string },
  ops: PaidChannelOps,
  limiter: RateLimiter,
  adminChats: () => Promise<string[]>,
  opts: { time: string; now?: Date }
): Promise<{ reported: number }> {
  const now = opts.now ?? new Date();
  if (localMinutes(now, org.timezone) < hhmmToMinutes(opts.time)) return { reported: 0 };
  const day = calendarDay(org.timezone, 0, now).toISOString().slice(0, 10);
  const channels = await prisma.paidChannel.findMany({ where: { organizationId: org.id, active: true } });
  let reported = 0;
  for (const channel of channels) {
    const key = `paid-audit:${channel.id}:${day}`;
    if (await prisma.jobRun.findUnique({ where: { key }, select: { key: true } })) continue;
    try {
      await prisma.jobRun.create({ data: { key } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
      throw err;
    }
    const report = await auditChannel(channel, ops, limiter, now);
    const kb = report.violators.length ? new InlineKeyboard().text(`🚫 ${report.violators.length} tasini chiqarish`, `pc:kick:${channel.id}`) : undefined;
    for (const chat of await adminChats()) await ops.dm(chat, auditReportText(report, org.timezone), kb);
    logger.info({ channel: channel.title, violators: report.violators.length, unknown: report.unknown }, 'paid channel audit');
    reported++;
  }
  return { reported };
}

/** Admin pressed "remove": kick every known member without an active subscription (admins excluded). */
export async function removeViolators(channel: PaidChannel, ops: PaidChannelOps, limiter: RateLimiter, now = new Date()): Promise<number> {
  const admins = new Set((await ops.adminIds(channel.chatId).catch(() => [] as bigint[])).map(String));
  let removed = 0;
  for (const v of await membersWithoutSubscription(channel.id, now)) {
    const id = v.member.telegramUserId;
    if (admins.has(id.toString())) continue;
    try {
      await limiter.take();
      await ops.kick(channel.chatId, id);
      await markMember(channel.id, { id }, 'LEFT', 'audit', now);
      removed++;
    } catch (err) {
      logger.warn({ user: String(id), err: (err as Error).message }, 'remove violator failed');
    }
  }
  return removed;
}
