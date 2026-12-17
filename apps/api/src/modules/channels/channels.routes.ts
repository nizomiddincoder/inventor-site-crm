import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { AppError, NotFoundError } from '../../lib/errors';
import { asyncHandler, ok, parsePagination, requireOrgId, toMeta } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { logActivity } from '../../lib/audit';
import { orgBotToken, sendTelegramMessage, tgEscape } from '../../lib/telegram';
import { botInfo, connectChat, parseChatRef } from './connect';
import { applySubscriptionPayment } from '../channel-subscriptions/channel-subscriptions.service';

/**
 * Closed (paid) Telegram channels for the staff: who is in a channel and who has
 * to pay. The channel itself is connected and policed by the centre's bot; this
 * only reads what the bot and the website payments have written.
 *
 *  GET  /api/channels                           channels with their counts
 *  GET  /api/channels/:id/people?filter&q&page  people of one channel
 *  GET  /api/channels/bot                        the centre's bot (username) and whether it is connected
 *  POST /api/channels/connect {chat}            connect a channel or group by ID, @name or link
 *  POST /api/channels/:id/subscriptions/:subId/extend {days, amount?}  a payment taken at the desk
 */
export const channelsRouter = Router();
channelsRouter.use(requirePermission('channels.read'));

const DAY = 86_400_000;
const SOON = 3 * DAY;

export type PersonState = 'ACTIVE' | 'EXPIRING' | 'EXPIRED' | 'NO_SUB';

export interface Person {
  key: string;
  subscriptionId: string | null;
  name: string;
  username: string | null;
  phone: string | null;
  telegramLinked: boolean;
  /** Seen joining and not leaving since. */
  inChannel: boolean;
  joinedAt: Date | null;
  expiresAt: Date | null;
  state: PersonState;
  /** Has to pay: the subscription ended or ends in 3 days, or sits in the channel without one. */
  needsPayment: boolean;
  lastPayment: { amount: number | null; at: Date } | null;
}

/** Joins the subscriptions and the members the bot has seen into one list. */
export function buildPeople(
  subs: {
    id: string; telegramUserId: bigint | null; phone: string | null; fullName: string | null; expiresAt: Date;
    payments: { amount: unknown; createdAt: Date }[];
  }[],
  members: { telegramUserId: bigint; username: string | null; firstName: string | null; status: string; joinedAt: Date | null }[],
  now: Date
): Person[] {
  const memberBy = new Map(members.map((m) => [m.telegramUserId.toString(), m]));
  const seen = new Set<string>();
  const people: Person[] = [];

  const stateOf = (expiresAt: Date | null): PersonState =>
    !expiresAt ? 'NO_SUB' : expiresAt <= now ? 'EXPIRED' : expiresAt.getTime() - now.getTime() <= SOON ? 'EXPIRING' : 'ACTIVE';

  for (const s of subs) {
    const tg = s.telegramUserId?.toString() ?? null;
    const m = tg ? memberBy.get(tg) : undefined;
    if (tg) seen.add(tg);
    const state = stateOf(s.expiresAt);
    const last = s.payments[0];
    people.push({
      key: s.id,
      subscriptionId: s.id,
      name: s.fullName || m?.firstName || m?.username || s.phone || '—',
      username: m?.username ?? null,
      phone: s.phone,
      telegramLinked: Boolean(tg),
      inChannel: m?.status === 'MEMBER',
      joinedAt: m?.joinedAt ?? null,
      expiresAt: s.expiresAt,
      state,
      needsPayment: state === 'EXPIRED' || state === 'EXPIRING',
      lastPayment: last ? { amount: last.amount === null || last.amount === undefined ? null : Number(last.amount), at: last.createdAt } : null,
    });
  }
  // people in the channel who never paid
  for (const m of members) {
    const tg = m.telegramUserId.toString();
    if (seen.has(tg) || m.status !== 'MEMBER') continue;
    people.push({
      key: `m-${tg}`, subscriptionId: null, name: m.firstName || m.username || tg, username: m.username, phone: null,
      telegramLinked: true, inChannel: true, joinedAt: m.joinedAt, expiresAt: null, state: 'NO_SUB', needsPayment: true, lastPayment: null,
    });
  }
  return people;
}

async function loadPeople(channelId: string, now = new Date()): Promise<Person[]> {
  const [subs, members] = await Promise.all([
    prisma.channelSubscription.findMany({
      where: { paidChannelId: channelId },
      select: {
        id: true, telegramUserId: true, phone: true, fullName: true, expiresAt: true,
        payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { amount: true, createdAt: true } },
      },
      take: 5000,
    }),
    prisma.channelMember.findMany({
      where: { paidChannelId: channelId },
      select: { telegramUserId: true, username: true, firstName: true, status: true, joinedAt: true },
      take: 5000,
    }),
  ]);
  return buildPeople(subs, members, now);
}

channelsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const channels = await prisma.paidChannel.findMany({ where: { organizationId: orgId }, orderBy: { title: 'asc' } });
    const rows = await Promise.all(
      channels.map(async (c) => {
        const people = await loadPeople(c.id);
        const count = (f: (p: Person) => boolean) => people.filter(f).length;
        return {
          id: c.id,
          title: c.title,
          active: c.active,
          inviteLink: c.inviteLink,
          inChannel: count((p) => p.inChannel),
          paid: count((p) => p.state === 'ACTIVE' || p.state === 'EXPIRING'),
          expiring: count((p) => p.state === 'EXPIRING'),
          expired: count((p) => p.state === 'EXPIRED'),
          unpaidInChannel: count((p) => p.state === 'NO_SUB' && p.inChannel),
          needPayment: count((p) => p.needsPayment),
        };
      })
    );
    ok(res, rows);
  })
);

channelsRouter.get(
  '/bot',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const token = await orgBotToken(orgId);
    const bot = token ? await botInfo(token) : null;
    ok(res, { connected: Boolean(bot), username: bot?.username ?? null });
  })
);

const connectSchema = z.object({ chat: z.string().trim().min(1).max(200) });

channelsRouter.post(
  '/connect',
  requirePermission('channels.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const { chat } = connectSchema.parse(req.body);
    const token = await orgBotToken(orgId);
    if (!token) throw new AppError('Connect the centre bot first (Settings > Telegram bot)', 422);
    const ref = parseChatRef(chat);
    if (!ref) throw new AppError('Send the chat ID, @name or a public t.me link. A private invite link cannot be read: send the ID instead', 422);

    const found = await connectChat(token, ref);
    const taken = await prisma.paidChannel.findUnique({ where: { chatId: found.chatId }, select: { organizationId: true } });
    if (taken && taken.organizationId !== orgId) throw new AppError('This chat is connected to another centre', 409);
    const channel = await prisma.paidChannel.upsert({
      where: { chatId: found.chatId },
      create: { organizationId: orgId, chatId: found.chatId, title: found.title, inviteLink: found.inviteLink, createdByUserId: ctx.id },
      update: { active: true, title: found.title, inviteLink: found.inviteLink },
    });
    await logActivity(ctx, { action: 'paid_channel.connected', entityType: 'PaidChannel', entityId: channel.id, meta: { title: found.title, via: 'panel' } }, req.ip ?? undefined);
    ok(
      res,
      { id: channel.id, title: channel.title, inviteLink: channel.inviteLink, isPublic: found.isPublic, username: found.username },
      { status: 201, message: 'Channel connected' }
    );
  })
);

const FILTERS = ['all', 'need_pay', 'active', 'expired', 'in_channel'] as const;

channelsRouter.get(
  '/:id/people',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const channel = await prisma.paidChannel.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    if (!channel) throw new NotFoundError('Channel not found');
    const filter = FILTERS.find((f) => f === req.query.filter) ?? 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const { page, limit, skip } = parsePagination(req.query);

    let people = await loadPeople(channel.id);
    if (filter === 'need_pay') people = people.filter((p) => p.needsPayment);
    if (filter === 'active') people = people.filter((p) => p.state === 'ACTIVE' || p.state === 'EXPIRING');
    if (filter === 'expired') people = people.filter((p) => p.state === 'EXPIRED');
    if (filter === 'in_channel') people = people.filter((p) => p.inChannel);
    if (q) people = people.filter((p) => [p.name, p.username, p.phone].some((v) => v?.toLowerCase().includes(q)));
    // those who must pay first, the earliest expiry on top
    people.sort((a, b) => Number(b.needsPayment) - Number(a.needsPayment) || (a.expiresAt?.getTime() ?? 0) - (b.expiresAt?.getTime() ?? 0));

    ok(res, people.slice(skip, skip + limit), { meta: toMeta(people.length, page, limit) });
  })
);

const extendSchema = z.object({
  days: z.coerce.number().int().min(1).max(3660),
  amount: z.coerce.number().nonnegative().max(1_000_000_000).optional(),
});

channelsRouter.post(
  '/:id/subscriptions/:subId/extend',
  requirePermission('channels.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const channel = await prisma.paidChannel.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    const sub = channel ? await prisma.channelSubscription.findFirst({ where: { id: req.params.subId, paidChannelId: channel.id } }) : null;
    if (!channel || !sub) throw new NotFoundError('Subscription not found');
    const input = extendSchema.parse(req.body);

    const result = await applySubscriptionPayment({
      paidChannelId: channel.id,
      organizationId: orgId,
      externalId: `desk:${randomUUID()}`,
      days: input.days,
      amount: input.amount,
      telegramUserId: sub.telegramUserId ?? undefined,
      phone: sub.telegramUserId ? undefined : sub.phone ?? undefined,
      fullName: sub.fullName ?? undefined,
    });
    await logActivity(
      ctx,
      { action: 'channel_subscription.extended', entityType: 'ChannelSubscription', entityId: sub.id, meta: { days: input.days, amount: input.amount ?? null, via: 'desk' } },
      req.ip ?? undefined
    );
    if (result.subscription.telegramUserId) {
      await sendTelegramMessage(
        orgId,
        result.subscription.telegramUserId.toString(),
        `✅ <b>${tgEscape(channel.title)}</b> obunasi uzaytirildi: ${result.subscription.expiresAt.toISOString().slice(0, 10)} gacha.`
      );
    }
    ok(res, { expiresAt: result.subscription.expiresAt }, { message: 'Subscription extended' });
  })
);
