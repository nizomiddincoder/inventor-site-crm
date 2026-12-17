/**
 * Announcements against a real PostgreSQL: audience resolution, the send
 * queue (429 retry, 403 failure, cancel, resume), scheduling, delivery stats,
 * channel registration.
 * Run: TEST_E2E=1 npm test -w @edu-crm/bot   (throwaway database only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { Bot } from 'grammy';
import { prisma } from '../../src/db';
import type { BotContext } from '../../src/context';
import type { OrgInfo } from '../../src/identity';
import { resolveAudience, type Audience } from '../../src/broadcast/audience';
import { processBroadcast, startBroadcast, startDueBroadcasts, type DeliveryStats, type WorkerDeps } from '../../src/broadcast/worker';
import { RateLimiter, type Clock } from '../../src/broadcast/rate-limit';
import { registerChannelTracking } from '../../src/features/broadcast';

const RUN_E2E = process.env.TEST_E2E === '1';

let org: OrgInfo;
const ids = { g1: '', g2: '', s1: '', s2: '', s3: '', chOn: '', chOff: '', adminUser: '' };

function fakeClock(): Clock & { t: number } {
  const c = { t: 0, now: () => c.t, sleep: async (ms: number) => void (c.t += ms) };
  return c;
}

function deps(send: WorkerDeps['send'], reports: DeliveryStats[], clock = fakeClock()): WorkerDeps & { clock: typeof clock } {
  return {
    send,
    report: async (_b, s) => void reports.push(s),
    limiter: new RateLimiter(25, clock),
    clock,
  };
}

async function draft(audience: Audience, extra: { scheduledAt?: Date; status?: 'DRAFT' | 'SCHEDULED' } = {}) {
  return prisma.broadcast.create({
    data: {
      organizationId: org.id,
      adminChatId: 1n,
      contentType: 'TEXT',
      text: 'Ertaga dars yo‘q',
      audience: audience as object,
      status: extra.status ?? 'DRAFT',
      scheduledAt: extra.scheduledAt,
    },
  });
}

describe.skipIf(!RUN_E2E)('announcements', () => {
  beforeAll(async () => {
    const o = await prisma.organization.create({ data: { name: 'E2E BC', slug: `e2e-bc-${Date.now()}` } });
    org = { id: o.id, name: o.name, phone: null, address: null, telegram: null, instagram: null, website: null, timezone: 'Asia/Tashkent', currency: 'UZS' };
    const course = await prisma.course.create({ data: { organizationId: org.id, name: 'English', price: 1 } });
    const g = (name: string) =>
      prisma.group.create({
        data: { organizationId: org.id, courseId: course.id, name, startDate: new Date(), days: [1], startTime: '10:00', endTime: '11:00' },
      });
    ids.g1 = (await g('EN-1')).id;
    ids.g2 = (await g('EN-2')).id;
    const st = (n: string) => prisma.student.create({ data: { organizationId: org.id, fullName: n, phone: `+99890${Math.floor(1e6 + Math.random() * 8e6)}` } });
    const [s1, s2, s3] = await Promise.all([st('S1'), st('S2'), st('S3')]);
    ids.s1 = s1.id; ids.s2 = s2.id; ids.s3 = s3.id;
    const enr = (studentId: string, groupId: string, status: 'ACTIVE' | 'CANCELLED' = 'ACTIVE') =>
      prisma.enrollment.create({ data: { organizationId: org.id, studentId, courseId: course.id, groupId, startDate: new Date(), price: 1, finalPrice: 1, status } });
    await enr(s1.id, ids.g1);
    await enr(s2.id, ids.g2);
    await enr(s3.id, ids.g1, 'CANCELLED');
    const acc = (tg: number, studentId: string) =>
      prisma.telegramAccount.create({ data: { organizationId: org.id, telegramUserId: BigInt(tg), chatId: BigInt(tg), phone: `+${tg}`, role: 'STUDENT', studentId } });
    await acc(8001, s1.id);
    await acc(8002, s2.id);
    await acc(8003, s3.id);
    ids.chOn = (await prisma.broadcastChannel.create({ data: { organizationId: org.id, chatId: -100111n, title: 'Inventor news', type: 'channel' } })).id;
    ids.chOff = (await prisma.broadcastChannel.create({ data: { organizationId: org.id, chatId: -100222n, title: 'Old', type: 'channel', active: false } })).id;

    const admin = await prisma.user.create({
      data: { organizationId: org.id, fullName: 'Admin', email: `e2e-bc-${Date.now()}@test.example`, phone: '+998712223344', passwordHash: 'x', role: 'ORG_ADMIN' },
    });
    ids.adminUser = admin.id;
    await prisma.telegramAccount.create({
      data: { organizationId: org.id, telegramUserId: 9001n, chatId: 9001n, phone: '+998712223344', role: 'ADMIN', userId: admin.id },
    });
  });

  afterAll(async () => {
    if (org?.id) {
      const where = { organizationId: org.id };
      await prisma.broadcast.deleteMany({ where }); // recipients cascade
      await prisma.broadcastChannel.deleteMany({ where });
      await prisma.telegramAccount.deleteMany({ where });
      await prisma.enrollment.deleteMany({ where });
      await prisma.group.deleteMany({ where });
      await prisma.student.deleteMany({ where });
      await prisma.course.deleteMany({ where });
      await prisma.user.deleteMany({ where });
      await prisma.organization.delete({ where: { id: org.id } });
    }
    await prisma.$disconnect();
  });

  it('resolves audiences: all students, one group (active only), channels (active only), de-duplicated', async () => {
    const chats = async (a: Audience) => (await resolveAudience(org.id, a)).map((t) => t.chatId.toString()).sort();
    expect(await chats({ allStudents: true, groupIds: [], channelIds: [] })).toEqual(['8001', '8002', '8003']);
    expect(await chats({ allStudents: false, groupIds: [ids.g1], channelIds: [] })).toEqual(['8001']);
    expect(await chats({ allStudents: false, groupIds: [], channelIds: [ids.chOn, ids.chOff] })).toEqual(['-100111']);
    expect(await chats({ allStudents: true, groupIds: [ids.g1], channelIds: [ids.chOn] })).toEqual(['-100111', '8001', '8002', '8003']);
  });

  it('sends through the queue; 429 is retried, 403 is a failure; stats are reported once', async () => {
    const b = await draft({ allStudents: false, groupIds: [ids.g1, ids.g2], channelIds: [ids.chOn] });
    expect(await startBroadcast(b.id)).toBe(3);
    expect(await startBroadcast(b.id)).toBe(0); // already claimed

    let tooFast = true;
    const delivered: string[] = [];
    const reports: DeliveryStats[] = [];
    const d = deps(async (_c, chatId) => {
      if (chatId === '8002') throw { error_code: 403, description: 'Forbidden: bot was blocked by the user' };
      if (chatId === '-100111' && tooFast) {
        tooFast = false;
        throw { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 3 } };
      }
      delivered.push(chatId);
    }, reports);

    const stats = await processBroadcast(b.id, d);
    expect(stats).toMatchObject({ total: 3, sent: 2, failed: 1, failedByReason: { blocked: 1 } });
    expect(delivered.sort()).toEqual(['-100111', '8001']);
    expect(reports).toHaveLength(1);
    expect(d.clock.t).toBeGreaterThanOrEqual(3000); // waited retry_after

    const after = await prisma.broadcast.findUniqueOrThrow({ where: { id: b.id }, include: { recipients: true } });
    expect(after).toMatchObject({ status: 'COMPLETED', sentCount: 2, failedCount: 1 });
    expect(after.recipients.find((r) => r.chatId === -100111n)).toMatchObject({ status: 'SENT', attempts: 2 });
    expect(after.recipients.find((r) => r.chatId === 8002n)?.error).toMatch(/^blocked/);
  });

  it('a cancelled broadcast stops and keeps the rest PENDING', async () => {
    const b = await draft({ allStudents: true, groupIds: [], channelIds: [ids.chOn] });
    expect(await startBroadcast(b.id)).toBe(4);
    let sends = 0;
    const reports: DeliveryStats[] = [];
    const d = { ...deps(async () => {
      sends++;
      if (sends === 1) await prisma.broadcast.update({ where: { id: b.id }, data: { status: 'CANCELLED' } });
    }, reports), batchSize: 1 };
    expect(await processBroadcast(b.id, d)).toBeNull();
    expect(sends).toBe(1);
    expect(reports).toHaveLength(0);
    expect(await prisma.broadcastRecipient.count({ where: { broadcastId: b.id, status: 'PENDING' } })).toBe(3);
  });

  it('scheduled broadcasts start only when due', async () => {
    const due = await draft({ allStudents: false, groupIds: [ids.g1], channelIds: [] }, { status: 'SCHEDULED', scheduledAt: new Date(Date.now() - 60_000) });
    const later = await draft({ allStudents: false, groupIds: [ids.g1], channelIds: [] }, { status: 'SCHEDULED', scheduledAt: new Date(Date.now() + 3600_000) });
    const started = await startDueBroadcasts(org.id);
    expect(started).toContain(due.id);
    expect(started).not.toContain(later.id);
    expect((await prisma.broadcast.findUniqueOrThrow({ where: { id: due.id } })).status).toBe('SENDING');
    expect((await prisma.broadcast.findUniqueOrThrow({ where: { id: later.id } })).status).toBe('SCHEDULED');
  });

  describe('channel registration (my_chat_member)', () => {
    function testBot() {
      const bot = new Bot<BotContext>('123456789:TEST_token_not_real_0123456789abcdef', {
        botInfo: {
          id: 42, is_bot: true, first_name: 'Bot', username: 'test_bot',
          can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false,
          can_connect_to_business: false, has_main_web_app: false,
        } as never, // test stub: skips getMe, no network
      });
      bot.api.config.use(async () => ({ ok: true, result: true }) as never); // no network
      registerChannelTracking(bot, async () => org);
      return bot;
    }
    const update = (fromId: number, chatId: number, status: 'administrator' | 'left') => ({
      update_id: Math.floor(Math.random() * 1e9),
      my_chat_member: {
        chat: { id: chatId, type: 'channel', title: 'Inventor Channel' },
        from: { id: fromId, is_bot: false, first_name: 'U' },
        date: 0,
        old_chat_member: { status: 'left', user: { id: 42, is_bot: true, first_name: 'Bot' } },
        new_chat_member:
          status === 'administrator'
            ? { status, user: { id: 42, is_bot: true, first_name: 'Bot' }, can_post_messages: true, can_be_edited: false, is_anonymous: false, can_manage_chat: true, can_delete_messages: true, can_manage_video_chats: false, can_restrict_members: false, can_promote_members: false, can_change_info: false, can_invite_users: true, can_post_stories: false, can_edit_stories: false, can_delete_stories: false }
            : { status, user: { id: 42, is_bot: true, first_name: 'Bot' } },
      },
    });

    it('registers a channel only when a CRM admin adds the bot; deactivates on removal', async () => {
      const bot = testBot();
      await bot.handleUpdate(update(5555, -100333, 'administrator') as never); // stranger
      expect(await prisma.broadcastChannel.findUnique({ where: { chatId: -100333n } })).toBeNull();

      await bot.handleUpdate(update(9001, -100333, 'administrator') as never); // linked admin
      expect(await prisma.broadcastChannel.findUnique({ where: { chatId: -100333n } })).toMatchObject({
        organizationId: org.id, title: 'Inventor Channel', active: true, addedByUserId: ids.adminUser,
      });

      await bot.handleUpdate(update(9001, -100333, 'left') as never);
      expect((await prisma.broadcastChannel.findUniqueOrThrow({ where: { chatId: -100333n } })).active).toBe(false);
    });
  });
});
