/**
 * POST /api/channel-subscriptions — the website reports paid-channel payments.
 * Run: TEST_E2E=1 npm test   (throwaway database only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';

const RUN_E2E = process.env.TEST_E2E === '1';
const SECRET = process.env.PAID_CHANNEL_WEBHOOK_SECRET!;
const DAY = 86_400_000;

let server: Server | null = null;
let baseUrl = '';
const ids = { org: '', channel: '' };

async function post(body: unknown, secret = SECRET) {
  const res = await fetch(`${baseUrl}/api/channel-subscriptions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': secret },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

describe.skipIf(!RUN_E2E)('paid channel webhook', () => {
  beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: 'E2E CS', slug: `e2e-cs-${Date.now()}` } });
    ids.org = org.id;
    ids.channel = (await prisma.paidChannel.create({
      data: { organizationId: org.id, chatId: -1008880001n, title: 'Premium', inviteLink: 'https://t.me/+abc' },
    })).id;
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (ids.org) {
      await prisma.activityLog.deleteMany({ where: { organizationId: ids.org } });
      await prisma.paidChannel.deleteMany({ where: { organizationId: ids.org } });
      await prisma.organization.delete({ where: { id: ids.org } });
    }
    server?.close();
    await prisma.$disconnect();
  });

  it('rejects a wrong secret and bad bodies', async () => {
    expect((await post({ channel_id: ids.channel, external_id: 'x', days: 30, phone: '901234567' }, 'wrong')).status).toBe(401);
    expect((await post({ channel_id: ids.channel, external_id: 'x', days: 30 })).status).toBe(422); // no identity
    expect((await post({ channel_id: ids.channel, external_id: 'x', phone: '901234567' })).status).toBe(422); // no days
    expect((await post({ channel_id: 'nope', external_id: 'x', days: 30, phone: '901234567' })).status).toBe(404);
  });

  it('creates a subscription by phone and returns a claim link', async () => {
    const r = await post({ channel_id: ids.channel, external_id: 'pay-1', days: 30, phone: '+998 90 123 45 67', full_name: 'Ali' });
    expect(r.status).toBe(201);
    expect(r.json.data).toMatchObject({ duplicate: false, linked: false, joinUrl: 'https://t.me/+abc' });
    expect(r.json.data.claimUrl).toMatch(/^https:\/\/t\.me\/edu_test_bot\?start=cs_[a-z0-9]{16}$/);
    const days = (new Date(r.json.data.expiresAt).getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(29.9);
  });

  it('the same payment twice is applied once', async () => {
    const before = await prisma.channelSubscription.findFirstOrThrow({ where: { paidChannelId: ids.channel, phoneKey: '901234567' } });
    const r = await post({ channel_id: ids.channel, external_id: 'pay-1', days: 30, phone: '901234567' });
    expect(r.status).toBe(200);
    expect(r.json.data.duplicate).toBe(true);
    const after = await prisma.channelSubscription.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.expiresAt.getTime()).toBe(before.expiresAt.getTime());
  });

  it('a new payment extends from the current end (not from today)', async () => {
    const before = await prisma.channelSubscription.findFirstOrThrow({ where: { paidChannelId: ids.channel, phoneKey: '901234567' } });
    const r = await post({ channel_id: ids.channel, external_id: 'pay-2', days: 30, phone: '901234567', telegram_user_id: '5550001' });
    expect(r.status).toBe(201);
    const after = await prisma.channelSubscription.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.expiresAt.getTime()).toBe(before.expiresAt.getTime() + 30 * DAY);
    expect(after.telegramUserId).toBe(5550001n); // the site sent the Telegram id → linked
    expect(r.json.data).toMatchObject({ linked: true, claimUrl: null });
    expect(await prisma.channelSubscription.count({ where: { paidChannelId: ids.channel } })).toBe(1);
  });

  it('accepts the Telegram chat id as channel_id and an explicit end date', async () => {
    const end = new Date(Date.now() + 7 * DAY).toISOString();
    const r = await post({ channel_id: '-1008880001', external_id: 'pay-3', expires_at: end, telegram_user_id: '5550002' });
    expect(r.status).toBe(201);
    expect(r.json.data.expiresAt).toBe(end);
  });
});
