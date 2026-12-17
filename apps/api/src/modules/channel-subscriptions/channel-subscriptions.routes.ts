import { Router, type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { AppError, NotFoundError, UnauthorizedError } from '../../lib/errors';
import { asyncHandler, ok } from '../../lib/response';
import { sendTelegramMessage, tgEscape } from '../../lib/telegram';
import { applySubscriptionPayment } from './channel-subscriptions.service';

/**
 * POST /api/channel-subscriptions — called by the WEBSITE after a successful
 * payment (no JWT; X-Webhook-Secret = PAID_CHANNEL_WEBHOOK_SECRET).
 * See edu-crm/PAID-CHANNEL.md for the contract.
 */
export const channelSubscriptionsWebhook = Router();

const bodySchema = z
  .object({
    channel_id: z.string().trim().min(1).max(40), // PaidChannel.id (cuid) or the Telegram chat id ("-100…")
    external_id: z.string().trim().min(1).max(100), // payment id on the website — idempotency key
    days: z.coerce.number().int().min(1).max(3660).optional(),
    expires_at: z.string().datetime().optional(),
    phone: z.string().trim().max(40).optional(),
    telegram_user_id: z.string().trim().regex(/^\d{1,15}$/).optional(),
    full_name: z.string().trim().max(120).optional(),
    amount: z.coerce.number().nonnegative().max(1_000_000_000).optional(),
  })
  .refine((b) => Boolean(b.days) !== Boolean(b.expires_at), { message: 'Send exactly one of days / expires_at', path: ['days'] })
  .refine((b) => Boolean(b.phone) || Boolean(b.telegram_user_id), { message: 'phone or telegram_user_id is required', path: ['phone'] });

function secretOk(provided: string): boolean {
  if (!env.PAID_CHANNEL_WEBHOOK_SECRET) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(env.PAID_CHANNEL_WEBHOOK_SECRET).digest();
  return crypto.timingSafeEqual(a, b);
}

channelSubscriptionsWebhook.post(
  '/',
  asyncHandler(async (req: Request, res: Response, _next: NextFunction) => {
    if (!env.PAID_CHANNEL_WEBHOOK_SECRET) throw new AppError('Paid channel webhook is not configured on the server', 503);
    if (!secretOk(req.get('x-webhook-secret') ?? '')) {
      logger.warn({ ip: req.ip }, 'Paid channel webhook: invalid secret');
      throw new UnauthorizedError('Invalid webhook secret');
    }
    const b = bodySchema.parse(req.body);
    const channel = await prisma.paidChannel.findFirst({
      where: /^-?\d+$/.test(b.channel_id) ? { chatId: BigInt(b.channel_id) } : { id: b.channel_id },
    });
    if (!channel || !channel.active) throw new NotFoundError('Paid channel not found');

    const result = await applySubscriptionPayment({
      paidChannelId: channel.id,
      organizationId: channel.organizationId,
      externalId: b.external_id,
      days: b.days,
      expiresAt: b.expires_at ? new Date(b.expires_at) : undefined,
      telegramUserId: b.telegram_user_id ? BigInt(b.telegram_user_id) : undefined,
      phone: b.phone,
      fullName: b.full_name,
      amount: b.amount,
    });
    const sub = result.subscription;
    const claimUrl = env.TELEGRAM_BOT_USERNAME ? `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=cs_${sub.claimCode}` : null;

    if (!result.duplicate) {
      await prisma.activityLog
        .create({
          data: {
            organizationId: channel.organizationId,
            action: result.extended ? 'channel_subscription.extended' : 'channel_subscription.created',
            entityType: 'ChannelSubscription',
            entityId: sub.id,
            meta: { externalId: b.external_id, days: b.days ?? null, expiresAt: sub.expiresAt.toISOString(), via: 'website' },
            ip: req.ip,
          },
        })
        .catch(() => undefined);
      // Already linked to Telegram → tell them right away (with the join link).
      if (sub.telegramUserId) {
        const until = sub.expiresAt.toISOString().slice(0, 10);
        await sendTelegramMessage(
          channel.organizationId,
          sub.telegramUserId.toString(),
          `✅ <b>${tgEscape(channel.title)}</b> obunasi ${result.extended ? 'uzaytirildi' : 'faollashdi'}: ${until} gacha.` +
            (channel.inviteLink ? `\nKanalga kirish: ${tgEscape(channel.inviteLink)} (so'rov yuboring — bot tasdiqlaydi)` : '')
        );
      }
    }

    ok(
      res,
      {
        subscriptionId: sub.id,
        expiresAt: sub.expiresAt,
        duplicate: result.duplicate,
        linked: Boolean(sub.telegramUserId),
        // Show this to the buyer: opening it links their Telegram account to the subscription.
        claimUrl: sub.telegramUserId ? null : claimUrl,
        joinUrl: channel.inviteLink,
      },
      { status: result.duplicate ? 200 : 201, message: result.duplicate ? 'Already applied' : 'Subscription updated' }
    );
  })
);
