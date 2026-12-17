import { Prisma, type ChannelSubscription, type PaidChannel } from '@prisma/client';
import { prisma } from '../db';
import { phoneKey } from '../phone';

/** Paid channel subscriptions — database side. Payments come from the website (apps/api channel-subscriptions). */

export const CLAIM_PREFIX = 'cs_';
const CLAIM_RE = /^cs_([a-z0-9]{8,32})$/;

export function isSubscriptionClaim(payload: string | undefined | null): boolean {
  return typeof payload === 'string' && CLAIM_RE.test(payload);
}

export async function paidChannelByChat(chatId: bigint): Promise<PaidChannel | null> {
  return prisma.paidChannel.findFirst({ where: { chatId, active: true } });
}

export function isActive(sub: Pick<ChannelSubscription, 'expiresAt'> | null | undefined, now = new Date()): boolean {
  return Boolean(sub && sub.expiresAt.getTime() > now.getTime());
}

/**
 * The subscriber's row for this channel: by Telegram id, or — if the user
 * shared their phone with the bot earlier — by phone (then the row gets the
 * Telegram id attached).
 */
export async function findSubscription(
  channel: Pick<PaidChannel, 'id' | 'organizationId'>,
  telegramUserId: bigint
): Promise<ChannelSubscription | null> {
  const direct = await prisma.channelSubscription.findUnique({
    where: { paidChannelId_telegramUserId: { paidChannelId: channel.id, telegramUserId } },
  });
  if (direct) return direct;

  const account = await prisma.telegramAccount.findUnique({
    where: { organizationId_telegramUserId: { organizationId: channel.organizationId, telegramUserId } },
    select: { phone: true },
  });
  const key = account ? phoneKey(account.phone) : null;
  if (!key) return null;
  const byPhone = await prisma.channelSubscription.findFirst({
    where: { paidChannelId: channel.id, phoneKey: key, telegramUserId: null },
    orderBy: { expiresAt: 'desc' },
  });
  if (!byPhone) return null;
  try {
    return await prisma.channelSubscription.update({ where: { id: byPhone.id }, data: { telegramUserId } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
    throw err;
  }
}

export type JoinDecision = { approve: true; sub: ChannelSubscription } | { approve: false; sub: ChannelSubscription | null };

export async function decideJoinRequest(
  channel: Pick<PaidChannel, 'id' | 'organizationId'>,
  telegramUserId: bigint,
  now = new Date()
): Promise<JoinDecision> {
  const sub = await findSubscription(channel, telegramUserId);
  return isActive(sub, now) ? { approve: true, sub: sub! } : { approve: false, sub };
}

export async function markMember(
  paidChannelId: string,
  user: { id: bigint; username?: string | null; firstName?: string | null },
  status: 'MEMBER' | 'LEFT',
  source: 'join_request' | 'chat_member' | 'audit' | 'expiry',
  now = new Date()
): Promise<void> {
  await prisma.channelMember.upsert({
    where: { paidChannelId_telegramUserId: { paidChannelId, telegramUserId: user.id } },
    create: {
      paidChannelId,
      telegramUserId: user.id,
      username: user.username ?? null,
      firstName: user.firstName ?? null,
      status,
      source,
      joinedAt: status === 'MEMBER' ? now : null,
      leftAt: status === 'LEFT' ? now : null,
      lastCheckedAt: now,
    },
    update: {
      ...(user.username !== undefined ? { username: user.username } : {}),
      ...(user.firstName !== undefined ? { firstName: user.firstName } : {}),
      status,
      ...(status === 'MEMBER' ? { joinedAt: now, leftAt: null, source } : { leftAt: now }),
      lastCheckedAt: now,
    },
  });
}

export type ClaimResult =
  | { ok: true; sub: ChannelSubscription; channel: PaidChannel; merged: boolean }
  | { ok: false; reason: 'not_found' | 'taken' };

/**
 * t.me/<bot>?start=cs_<code> → attach this Telegram account to the
 * subscription bought on the website. If the user already had a row for the
 * same channel, the two are merged (latest expiry wins, payments moved).
 */
export async function claimSubscription(payload: string, telegramUserId: bigint): Promise<ClaimResult> {
  const code = CLAIM_RE.exec(payload)?.[1];
  if (!code) return { ok: false, reason: 'not_found' };
  return prisma.$transaction(async (tx) => {
    const sub = await tx.channelSubscription.findUnique({ where: { claimCode: code }, include: { paidChannel: true } });
    if (!sub) return { ok: false as const, reason: 'not_found' as const };
    if (sub.telegramUserId === telegramUserId) return { ok: true as const, sub, channel: sub.paidChannel, merged: false };
    if (sub.telegramUserId) return { ok: false as const, reason: 'taken' as const };

    const existing = await tx.channelSubscription.findUnique({
      where: { paidChannelId_telegramUserId: { paidChannelId: sub.paidChannelId, telegramUserId } },
    });
    if (existing) {
      const expiresAt = existing.expiresAt > sub.expiresAt ? existing.expiresAt : sub.expiresAt;
      await tx.channelSubscriptionPayment.updateMany({ where: { subscriptionId: sub.id }, data: { subscriptionId: existing.id } });
      await tx.channelSubscription.delete({ where: { id: sub.id } });
      const merged = await tx.channelSubscription.update({
        where: { id: existing.id },
        data: { expiresAt, phone: existing.phone ?? sub.phone, phoneKey: existing.phoneKey ?? sub.phoneKey, fullName: existing.fullName ?? sub.fullName },
      });
      return { ok: true as const, sub: merged, channel: sub.paidChannel, merged: true };
    }
    const updated = await tx.channelSubscription.update({ where: { id: sub.id }, data: { telegramUserId } });
    return { ok: true as const, sub: updated, channel: sub.paidChannel, merged: false };
  });
}

/** Known MEMBERs of the channel that have no active subscription (admins excluded by the caller). */
export async function membersWithoutSubscription(paidChannelId: string, now = new Date()) {
  const members = await prisma.channelMember.findMany({ where: { paidChannelId, status: 'MEMBER' } });
  if (!members.length) return [];
  const subs = await prisma.channelSubscription.findMany({
    where: { paidChannelId, telegramUserId: { in: members.map((m) => m.telegramUserId) } },
    select: { telegramUserId: true, expiresAt: true },
  });
  const expiryBy = new Map(subs.map((s) => [s.telegramUserId!.toString(), s.expiresAt]));
  return members
    .map((m) => ({ member: m, expiresAt: expiryBy.get(m.telegramUserId.toString()) ?? null }))
    .filter((x) => !x.expiresAt || x.expiresAt.getTime() <= now.getTime());
}
