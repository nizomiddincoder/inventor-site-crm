/**
 * Paid channel control against a real PostgreSQL: join requests, claims,
 * expiry warnings/removal, daily audit. Telegram calls are recorded, never sent.
 * Run: TEST_E2E=1 npm test -w @edu-crm/bot   (throwaway database only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { Bot } from 'grammy';
import { prisma } from '../../src/db';
import type { BotContext } from '../../src/context';
import type { OrgInfo } from '../../src/identity';
import { registerPaidChannelUpdates } from '../../src/features/paid-channels';
import { claimSubscription } from '../../src/paid/service';
import { runChannelExpiry } from '../../src/paid/expiry';
import { auditChannel, removeViolators, runDailyAudit } from '../../src/paid/audit';
import type { MemberState, PaidChannelOps } from '../../src/paid/ops';
import { RateLimiter } from '../../src/broadcast/rate-limit';

const RUN_E2E = process.env.TEST_E2E === '1';
const TZ = 'Asia/Tashkent';
const CHAT = -1009990001n;
const H = 3_600_000;
const D = 24 * H;

let org: OrgInfo;
let channelId = '';
const fast = () => new RateLimiter(1000);

/** Fake Telegram for the logic modules. */
function fakeOps(states: Record<string, MemberState> = {}, admins: bigint[] = [], total = 0) {
  const calls: { op: string; user?: string; text?: string }[] = [];
  const ops: PaidChannelOps = {
    approve: async (_c, u) => void calls.push({ op: 'approve', user: String(u) }),
    decline: async (_c, u) => void calls.push({ op: 'decline', user: String(u) }),
    kick: async (_c, u) => void calls.push({ op: 'kick', user: String(u) }),
    memberState: async (_c, u) => states[String(u)] ?? 'member',
    memberCount: async () => total,
    adminIds: async () => admins,
    dm: async (c, text) => (calls.push({ op: 'dm', user: String(c), text }), true),
  };
  return { ops, calls };
}

async function sub(tg: bigint | null, expiresInMs: number, extra: Record<string, unknown> = {}) {
  return prisma.channelSubscription.create({
    data: {
      organizationId: org.id, paidChannelId: channelId, telegramUserId: tg,
      claimCode: `code${Math.random().toString(36).slice(2, 14)}`, expiresAt: new Date(Date.now() + expiresInMs), ...extra,
    },
  });
}

describe.skipIf(!RUN_E2E)('paid channel control', () => {
  beforeAll(async () => {
    const o = await prisma.organization.create({ data: { name: 'E2E PAID', slug: `e2e-paid-${Date.now()}`, timezone: TZ } });
    org = { id: o.id, name: o.name, phone: null, address: null, telegram: null, instagram: null, website: null, timezone: TZ, currency: 'UZS' };
    channelId = (await prisma.paidChannel.create({
      data: { organizationId: o.id, chatId: CHAT, title: 'Inventor Premium', inviteLink: 'https://t.me/+join' },
    })).id;
    await sub(8101n, 10 * D); // active
    await sub(8102n, -D); // expired
    await sub(null, 5 * D, { phone: '+998901234567', phoneKey: '901234567' }); // paid on site by phone, not linked yet
    // 8103 shared that phone with the bot earlier
    await prisma.telegramAccount.create({
      data: { organizationId: o.id, telegramUserId: 8103n, chatId: 8103n, phone: '+998901234567', role: 'LEAD' },
    });
  });

  afterAll(async () => {
    if (org?.id) {
      await prisma.paidChannel.deleteMany({ where: { organizationId: org.id } }); // subs, payments, members cascade
      await prisma.telegramAccount.deleteMany({ where: { organizationId: org.id } });
      await prisma.jobRun.deleteMany({ where: { key: { contains: channelId } } });
      await prisma.organization.delete({ where: { id: org.id } });
    }
    await prisma.$disconnect();
  });

  describe('join requests through the real update handlers', () => {
    const calls: { method: string; payload: Record<string, unknown> }[] = [];
    let bot: Bot<BotContext>;
    beforeAll(() => {
      bot = new Bot<BotContext>('123456789:TEST_token_not_real_0123456789abcdef', {
        botInfo: { id: 42, is_bot: true, first_name: 'Bot', username: 'test_bot' } as never,
      });
      bot.api.config.use(async (_prev, method, payload) => {
        calls.push({ method, payload: payload as Record<string, unknown> });
        return { ok: true, result: true } as never;
      });
      registerPaidChannelUpdates(bot, async () => org, fast());
    });
    const joinRequest = (userId: number) => ({
      update_id: Math.floor(Math.random() * 1e9),
      chat_join_request: {
        chat: { id: Number(CHAT), type: 'channel', title: 'Inventor Premium' },
        from: { id: userId, is_bot: false, first_name: `U${userId}` },
        user_chat_id: userId,
        date: 0,
      },
    });
    const methodsFor = (userId: number) =>
      calls.filter((c) => c.payload.user_id === userId || c.payload.chat_id === String(userId)).map((c) => c.method);

    it('active subscriber → approved, recorded as member, welcomed', async () => {
      await bot.handleUpdate(joinRequest(8101) as never);
      expect(methodsFor(8101)).toEqual(['approveChatJoinRequest', 'sendMessage']);
      expect(await prisma.channelMember.findFirst({ where: { paidChannelId: channelId, telegramUserId: 8101n } })).toMatchObject({ status: 'MEMBER', source: 'join_request' });
    });

    it('expired or unknown → declined with an explanation', async () => {
      await bot.handleUpdate(joinRequest(8102) as never);
      await bot.handleUpdate(joinRequest(8199) as never);
      expect(methodsFor(8102)).toEqual(['declineChatJoinRequest', 'sendMessage']);
      expect(methodsFor(8199)).toEqual(['declineChatJoinRequest', 'sendMessage']);
      const dm = calls.find((c) => c.method === 'sendMessage' && c.payload.chat_id === '8199')!;
      expect(String(dm.payload.text)).toContain('faol obuna topilmadi');
    });

    it('paid on the site by phone + same phone shared with the bot → approved and linked', async () => {
      await bot.handleUpdate(joinRequest(8103) as never);
      expect(methodsFor(8103)[0]).toBe('approveChatJoinRequest');
      expect(await prisma.channelSubscription.count({ where: { paidChannelId: channelId, telegramUserId: 8103n } })).toBe(1);
    });

    it('chat_member leave is tracked', async () => {
      await bot.handleUpdate({
        update_id: 1,
        chat_member: {
          chat: { id: Number(CHAT), type: 'channel', title: 'Inventor Premium' },
          from: { id: 8101, is_bot: false, first_name: 'U' },
          date: 0,
          old_chat_member: { status: 'member', user: { id: 8101, is_bot: false, first_name: 'U' } },
          new_chat_member: { status: 'left', user: { id: 8101, is_bot: false, first_name: 'U' } },
        },
      } as never);
      expect((await prisma.channelMember.findFirstOrThrow({ where: { paidChannelId: channelId, telegramUserId: 8101n } })).status).toBe('LEFT');
    });
  });

  it('claim link: binds once, refuses another account, merges into an existing row', async () => {
    const s = await sub(null, 30 * D);
    const r = await claimSubscription(`cs_${s.claimCode}`, 8201n);
    expect(r).toMatchObject({ ok: true, merged: false });
    expect(await claimSubscription(`cs_${s.claimCode}`, 8202n)).toEqual({ ok: false, reason: 'taken' });

    const second = await sub(null, 60 * D); // bought again on the site with another email/phone
    const merged = await claimSubscription(`cs_${second.claimCode}`, 8201n);
    expect(merged).toMatchObject({ ok: true, merged: true });
    const rows = await prisma.channelSubscription.findMany({ where: { paidChannelId: channelId, telegramUserId: 8201n } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.expiresAt.getTime()).toBe(second.expiresAt.getTime()); // latest expiry wins
  });

  describe('expiry', () => {
    it('3-day and 1-day warnings once; expired member removed (ban+unban); admins never removed', async () => {
      await sub(8301n, 2 * D); // → 3d warning
      await sub(8302n, 10 * H); // → 1d warning
      await sub(8303n, -H); // → remove
      await sub(8304n, -H); // channel admin → keep
      const { ops, calls } = fakeOps({ '8303': 'member', '8304': 'admin' });
      const at = new Date(); // run "now"; notify hours wide open for the test
      const r = await runChannelExpiry(org, ops, fast(), { timeZone: TZ, notifyHours: '00:00-23:59', now: at });
      expect(r.warned3d).toBeGreaterThanOrEqual(1);
      expect(r.warned1d).toBeGreaterThanOrEqual(1);
      expect(calls.filter((c) => c.op === 'kick').map((c) => c.user)).toContain('8303');
      expect(calls.filter((c) => c.op === 'kick').map((c) => c.user)).not.toContain('8304');
      expect(r.skippedAdmins).toBe(1);
      expect((await prisma.channelMember.findFirstOrThrow({ where: { paidChannelId: channelId, telegramUserId: 8303n } })).status).toBe('LEFT');

      const again = fakeOps({ '8303': 'member' });
      await runChannelExpiry(org, again.ops, fast(), { timeZone: TZ, notifyHours: '00:00-23:59', now: at });
      expect(again.calls.filter((c) => ['8301', '8302', '8303'].includes(c.user ?? ''))).toHaveLength(0); // nothing twice
    });

    it('a renewed subscription is warned again before its new end', async () => {
      const s = await prisma.channelSubscription.findFirstOrThrow({ where: { paidChannelId: channelId, telegramUserId: 8301n } });
      await prisma.channelSubscription.update({ where: { id: s.id }, data: { expiresAt: new Date(s.expiresAt.getTime() + 12 * H) } });
      const { ops, calls } = fakeOps();
      await runChannelExpiry(org, ops, fast(), { timeZone: TZ, notifyHours: '00:00-23:59' });
      expect(calls.some((c) => c.op === 'dm' && c.user === '8301')).toBe(true);
    });

    it('no warnings outside notify hours (removal still happens)', async () => {
      await sub(8401n, 2 * D);
      await sub(8402n, -H);
      const { ops, calls } = fakeOps({ '8402': 'member' });
      const night = new Date();
      night.setUTCHours(21, 0, 0, 0); // 02:00 in Tashkent
      await runChannelExpiry(org, ops, fast(), { timeZone: TZ, notifyHours: '09:00-21:00', now: night });
      expect(calls.some((c) => c.op === 'dm' && c.user === '8401')).toBe(false);
      expect(calls.some((c) => c.op === 'kick' && c.user === '8402')).toBe(true);
    });
  });

  describe('daily audit', () => {
    it('finds members without an active subscription, reports unknown members, removes on demand', async () => {
      // 8501 joined by some other link (no subscription); 8101 left earlier; 8103 active member
      await prisma.channelMember.createMany({
        data: [
          { paidChannelId: channelId, telegramUserId: 8501n, firstName: 'Bepul', status: 'MEMBER', source: 'chat_member' },
          { paidChannelId: channelId, telegramUserId: 8502n, firstName: 'Ketgan', status: 'MEMBER', source: 'chat_member' },
        ],
      });
      const { ops } = fakeOps({ '8502': 'left' }, [7000n], 20);
      const channel = await prisma.paidChannel.findUniqueOrThrow({ where: { id: channelId } });
      const report = await auditChannel(channel, ops, fast());
      expect(report.violators.map((v) => String(v.telegramUserId))).toEqual(['8501']);
      expect((await prisma.channelMember.findFirstOrThrow({ where: { paidChannelId: channelId, telegramUserId: 8502n } })).status).toBe('LEFT');
      expect(report.unknown).toBe(20 - 1 - report.knownMembers); // total − admins − known

      const sent: string[] = [];
      const daily = fakeOps({}, [7000n], 20);
      daily.ops.dm = async (c, text) => (sent.push(`${c}:${text.slice(0, 20)}`), true);
      expect(await runDailyAudit(org, daily.ops, fast(), async () => ['999'], { time: '00:00' })).toEqual({ reported: 1 });
      expect(await runDailyAudit(org, daily.ops, fast(), async () => ['999'], { time: '00:00' })).toEqual({ reported: 0 });
      expect(sent).toHaveLength(1);

      const kick = fakeOps({}, [7000n]);
      expect(await removeViolators(channel, kick.ops, fast())).toBe(1);
      expect(kick.calls.filter((c) => c.op === 'kick').map((c) => c.user)).toEqual(['8501']);
    });
  });
});
