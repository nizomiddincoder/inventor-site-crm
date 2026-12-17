import crypto from 'node:crypto';
import type { ChannelSubscription } from '@prisma/client';
import { normalizeUzPhone } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../lib/errors';

/**
 * Website → CRM: "this person paid for N days of channel X".
 * One ChannelSubscription per (channel, person); payments extend expiresAt
 * from max(now, current expiry). Idempotent per (channel, externalId), and
 * serialised per channel+person with an advisory lock (same idea as leads).
 */
export interface SubscriptionPaymentInput {
  paidChannelId: string;
  organizationId: string;
  externalId: string;
  days?: number;
  expiresAt?: Date;
  telegramUserId?: bigint;
  phone?: string;
  fullName?: string;
  amount?: number;
  now?: Date;
}

export interface SubscriptionPaymentResult {
  subscription: ChannelSubscription;
  duplicate: boolean;
  extended: boolean;
}

const DAY_MS = 86_400_000;

export function newClaimCode(): string {
  // 16 chars of [a-z0-9] → deep link payload "cs_<code>" (Telegram allows [A-Za-z0-9_-], ≤64)
  return crypto.randomBytes(12).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().padEnd(16, '0').slice(0, 16);
}

export function phoneKeyOf(phone: string | undefined | null): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : null;
}

/** New expiry: explicit date, or `days` added to max(now, current expiry). */
export function computeExpiry(current: Date | null, input: { days?: number; expiresAt?: Date }, now: Date): Date {
  if (input.expiresAt) return input.expiresAt;
  const base = current && current > now ? current : now;
  return new Date(base.getTime() + (input.days ?? 0) * DAY_MS);
}

export async function applySubscriptionPayment(input: SubscriptionPaymentInput): Promise<SubscriptionPaymentResult> {
  const now = input.now ?? new Date();
  const phone = input.phone ? normalizeUzPhone(input.phone) ?? `+${input.phone.replace(/\D/g, '')}` : undefined;
  const phoneKey = phoneKeyOf(phone);
  if (!input.telegramUserId && !phoneKey) {
    throw new AppError('Validation failed', 422, [{ field: 'phone', message: 'phone or telegram_user_id is required' }]);
  }
  const identity = input.telegramUserId ? `tg:${input.telegramUserId}` : `ph:${phoneKey}`;

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`channel-sub:${input.paidChannelId}:${identity}`}))`;

    const paid = await tx.channelSubscriptionPayment.findUnique({
      where: { paidChannelId_externalId: { paidChannelId: input.paidChannelId, externalId: input.externalId } },
      include: { subscription: true },
    });
    if (paid) return { subscription: paid.subscription, duplicate: true, extended: false };

    // Find the subscriber: by Telegram id first, then by phone.
    let sub = input.telegramUserId
      ? await tx.channelSubscription.findUnique({
          where: { paidChannelId_telegramUserId: { paidChannelId: input.paidChannelId, telegramUserId: input.telegramUserId } },
        })
      : null;
    if (!sub && phoneKey) {
      sub = await tx.channelSubscription.findFirst({
        where: { paidChannelId: input.paidChannelId, phoneKey },
        orderBy: { expiresAt: 'desc' },
      });
      // Phone matched an unclaimed row and the site now knows the Telegram id → attach it.
      if (sub && input.telegramUserId && sub.telegramUserId && sub.telegramUserId !== input.telegramUserId) sub = null;
    }

    const expiresAt = computeExpiry(sub?.expiresAt ?? null, input, now);
    if (expiresAt <= now) {
      throw new AppError('Validation failed', 422, [{ field: 'expires_at', message: 'Subscription end must be in the future' }]);
    }

    const extended = Boolean(sub);
    sub = sub
      ? await tx.channelSubscription.update({
          where: { id: sub.id },
          data: {
            expiresAt,
            telegramUserId: sub.telegramUserId ?? input.telegramUserId ?? null,
            phone: sub.phone ?? phone ?? null,
            phoneKey: sub.phoneKey ?? phoneKey,
            fullName: input.fullName ?? sub.fullName,
          },
        })
      : await tx.channelSubscription.create({
          data: {
            organizationId: input.organizationId,
            paidChannelId: input.paidChannelId,
            telegramUserId: input.telegramUserId ?? null,
            phone: phone ?? null,
            phoneKey,
            fullName: input.fullName ?? null,
            claimCode: newClaimCode(),
            expiresAt,
          },
        });

    await tx.channelSubscriptionPayment.create({
      data: {
        paidChannelId: input.paidChannelId,
        subscriptionId: sub.id,
        externalId: input.externalId,
        days: input.days ?? null,
        amount: input.amount ?? null,
        expiresAtAfter: expiresAt,
      },
    });
    return { subscription: sub, duplicate: false, extended };
  });
}
