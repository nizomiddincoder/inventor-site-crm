import { InlineKeyboard } from 'grammy';
import { prisma, logger } from '../db';
import { esc } from '../menu';
import { withinWorkHours } from '../sla';
import type { RateLimiter } from '../broadcast/rate-limit';
import { formatInstantDate, formatInstantTime } from '../time';
import { markMember } from './service';
import type { PaidChannelOps } from './ops';

const HOUR = 3_600_000;

/**
 * Which warning (if any) is due now. `remainingMs` = expiresAt − now.
 *   24 h < remaining ≤ 72 h → '3d' (once per expiry date)
 *   0 < remaining ≤ 24 h    → '1d' (once per expiry date; also covers a missed '3d')
 * `warned3dFor` / `warned1dFor` hold the expiresAt they were sent for, so an
 * extended subscription is warned again before its NEW end.
 */
export function warningDue(
  sub: { expiresAt: Date; warned3dFor: Date | null; warned1dFor: Date | null },
  now: Date
): '3d' | '1d' | null {
  const remaining = sub.expiresAt.getTime() - now.getTime();
  const same = (d: Date | null) => d !== null && d.getTime() === sub.expiresAt.getTime();
  if (remaining <= 0) return null;
  if (remaining <= 24 * HOUR) return same(sub.warned1dFor) ? null : '1d';
  if (remaining <= 72 * HOUR) return same(sub.warned3dFor) || same(sub.warned1dFor) ? null : '3d';
  return null;
}

export interface ExpiryOptions {
  timeZone: string;
  siteUrl?: string;
  /** Warnings only inside these local hours (removal happens any time). */
  notifyHours?: string;
  now?: Date;
}

export interface ExpiryResult {
  warned3d: number;
  warned1d: number;
  removed: number;
  skippedAdmins: number;
}

function renewKeyboard(siteUrl?: string): InlineKeyboard | undefined {
  return siteUrl ? new InlineKeyboard().url("💳 Obunani uzaytirish", siteUrl) : undefined;
}

export async function runChannelExpiry(
  org: { id: string },
  ops: PaidChannelOps,
  limiter: RateLimiter,
  opts: ExpiryOptions
): Promise<ExpiryResult> {
  const now = opts.now ?? new Date();
  const result: ExpiryResult = { warned3d: 0, warned1d: 0, removed: 0, skippedAdmins: 0 };
  const channels = await prisma.paidChannel.findMany({ where: { organizationId: org.id, active: true } });
  const when = (d: Date) => `${formatInstantDate(d, opts.timeZone)} ${formatInstantTime(d, opts.timeZone)}`;

  for (const channel of channels) {
    // ── Warnings (3 days / 1 day before) ──
    if (withinWorkHours(opts.notifyHours, opts.timeZone, now)) {
      const soon = await prisma.channelSubscription.findMany({
        where: { paidChannelId: channel.id, telegramUserId: { not: null }, expiresAt: { gt: now, lte: new Date(now.getTime() + 72 * HOUR) } },
      });
      for (const sub of soon) {
        const kind = warningDue(sub, now);
        if (!kind) continue;
        const claimed = await prisma.channelSubscription.updateMany({
          where: { id: sub.id, expiresAt: sub.expiresAt, warned1dFor: sub.warned1dFor, warned3dFor: sub.warned3dFor },
          data: kind === '1d' ? { warned1dFor: sub.expiresAt, warned3dFor: sub.expiresAt } : { warned3dFor: sub.expiresAt },
        });
        if (claimed.count !== 1) continue;
        await limiter.take();
        await ops.dm(
          sub.telegramUserId!,
          `⏳ <b>${esc(channel.title)}</b> obunangiz ${kind === '1d' ? '<b>1 kundan kam</b>' : '<b>3 kundan</b>'} keyin tugaydi: ${when(sub.expiresAt)}.\n` +
            "Uzaytirmasangiz, muddat tugagach kanaldan avtomatik chiqarilasiz.",
          renewKeyboard(opts.siteUrl)
        );
        if (kind === '1d') result.warned1d++;
        else result.warned3d++;
      }
    }

    // ── Expired: remove from the channel (ban + unban), once per expiry date ──
    const expired = await prisma.channelSubscription.findMany({
      where: { paidChannelId: channel.id, telegramUserId: { not: null }, expiresAt: { lte: now } },
    });
    for (const sub of expired) {
      if (sub.expiredHandledFor && sub.expiredHandledFor.getTime() === sub.expiresAt.getTime()) continue;
      const claimed = await prisma.channelSubscription.updateMany({
        where: { id: sub.id, expiresAt: sub.expiresAt, expiredHandledFor: sub.expiredHandledFor },
        data: { expiredHandledFor: sub.expiresAt },
      });
      if (claimed.count !== 1) continue;
      const userId = sub.telegramUserId!;
      await limiter.take();
      const state = await ops.memberState(channel.chatId, userId);
      if (state === 'admin') {
        result.skippedAdmins++;
        continue; // never remove channel admins
      }
      if (state !== 'left') {
        try {
          await limiter.take();
          await ops.kick(channel.chatId, userId);
          result.removed++;
        } catch (err) {
          logger.warn({ channel: channel.title, user: String(userId), err: (err as Error).message }, 'could not remove expired member');
        }
      }
      await markMember(channel.id, { id: userId }, 'LEFT', 'expiry', now);
      await limiter.take();
      await ops.dm(
        userId,
        `⌛ <b>${esc(channel.title)}</b> obunangiz tugadi (${when(sub.expiresAt)}), kanaldan chiqarildingiz.\n` +
          "To'lovdan so'ng kanal havolasi orqali qayta qo'shilish so'rovini yuboring — bot avtomatik tasdiqlaydi.",
        renewKeyboard(opts.siteUrl)
      );
    }
  }
  if (result.warned3d || result.warned1d || result.removed) logger.info(result, 'paid channel expiry run');
  return result;
}
