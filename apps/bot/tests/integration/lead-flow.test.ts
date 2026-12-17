/**
 * Bot lead flow + response SLA against a real PostgreSQL.
 * Run: TEST_E2E=1 npm test -w @edu-crm/bot   (use a throwaway database, never the live one)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../src/db';
import { linkAccount, type OrgInfo } from '../../src/identity';
import { upsertInboundLead } from '../../src/leads';
import { runSlaCheck, type SlaOptions } from '../../src/sla';
import type { SendHtml } from '../../src/notify';

const RUN_E2E = process.env.TEST_E2E === '1';

let org: OrgInfo;
const sent: { chatId: string; html: string }[] = [];
const fakeSend: SendHtml = async (chatId, html) => {
  sent.push({ chatId, html });
  return true;
};

const profile = (id: number, firstName = 'Aziz') => ({ telegramUserId: id, chatId: id, firstName, username: `user${id}` });
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const sla = (extra: Partial<SlaOptions> = {}): SlaOptions => ({ minutes: 15, ...extra });

describe.skipIf(!RUN_E2E)('bot lead flow', () => {
  let adminUserId = '';

  beforeAll(async () => {
    const created = await prisma.organization.create({
      data: { name: 'E2E Bot', slug: `e2e-bot-${Date.now()}` },
    });
    org = {
      id: created.id, name: created.name, phone: null, address: null, telegram: null,
      instagram: null, website: null, timezone: 'Asia/Tashkent', currency: 'UZS',
    };
    const admin = await prisma.user.create({
      data: {
        organizationId: org.id, fullName: 'Admin', email: `e2e-bot-admin-${Date.now()}@test.example`,
        phone: '+998 71 200 00 01', passwordHash: 'x', role: 'ORG_ADMIN',
      },
    });
    adminUserId = admin.id;
    // The admin has linked the bot → receives SLA alerts.
    await prisma.telegramAccount.create({
      data: {
        organizationId: org.id, telegramUserId: 900001n, chatId: 900001n, phone: '+998712000001',
        role: 'ADMIN', userId: admin.id,
      },
    });
  });

  afterAll(async () => {
    if (org?.id) {
      await prisma.telegramAccount.deleteMany({ where: { organizationId: org.id } });
      await prisma.notification.deleteMany({ where: { organizationId: org.id } });
      await prisma.activityLog.deleteMany({ where: { organizationId: org.id } });
      await prisma.leadActivity.deleteMany({ where: { organizationId: org.id } });
      await prisma.lead.deleteMany({ where: { organizationId: org.id } });
      await prisma.user.deleteMany({ where: { organizationId: org.id } });
      await prisma.organization.delete({ where: { id: org.id } });
    }
    await prisma.$disconnect();
  });

  it('contact → TELEGRAM lead with typed name and /start payload as campaign', async () => {
    const { account, leadCreated } = await linkAccount(org, profile(1001), '+998901112233', {
      fullName: 'Aziz Karimov',
      campaign: 'reklama1',
    });
    expect(leadCreated).toBe(true);
    expect(account.role).toBe('LEAD');
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: account.leadId! } });
    expect(lead).toMatchObject({
      fullName: 'Aziz Karimov',
      phone: '+998901112233',
      source: 'TELEGRAM',
      campaign: 'reklama1',
      telegramUsername: '@user1001',
      status: 'NEW',
    });
    expect(lead.awaitingResponseSince).not.toBeNull();
  });

  it('same phone (stored free-form by a manager) → no duplicate, existing lead updated', async () => {
    await prisma.lead.create({
      data: { organizationId: org.id, fullName: 'Manager Typed', phone: '90 444 55 66', source: 'WALK_IN' },
    });
    const { account, leadCreated } = await linkAccount(org, profile(1002, 'Bobur'), '998904445566', {
      fullName: 'Bobur',
      campaign: 'reklama2',
    });
    expect(leadCreated).toBe(false);
    const leads = await prisma.lead.findMany({ where: { organizationId: org.id, phone: { contains: '445' } } });
    expect(leads).toHaveLength(1);
    expect(leads[0]!.id).toBe(account.leadId);
    expect(leads[0]!.fullName).toBe('Manager Typed'); // manager-curated name kept
    expect(leads[0]!.source).toBe('WALK_IN'); // original source kept
    expect(leads[0]!.campaign).toBe('reklama2');
  });

  it('concurrent inbound requests for one phone create exactly one lead', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        upsertInboundLead(org.id, { fullName: 'Race', phone: '+998935550000', source: 'TELEGRAM', channel: 'test' })
      )
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await prisma.lead.count({ where: { organizationId: org.id, phone: '+998935550000' } })).toBe(1);
  });

  describe('response SLA', () => {
    it('alerts the admin once after 15 minutes without a response', async () => {
      const { lead } = await upsertInboundLead(org.id, {
        fullName: 'Kutayotgan', phone: '+998977770001', source: 'TELEGRAM', campaign: 'reklama1', channel: 'test',
      });
      await prisma.lead.update({ where: { id: lead.id }, data: { awaitingResponseSince: minutesAgo(16) } });
      sent.length = 0;

      const r1 = await runSlaCheck(org, fakeSend, sla());
      expect(r1.alerted).toBeGreaterThanOrEqual(1);
      const alert = sent.find((s) => s.html.includes('Kutayotgan'));
      expect(alert?.chatId).toBe('900001');
      expect(alert?.html).toContain('reklama1');
      expect(await prisma.notification.count({ where: { userId: adminUserId, entityId: lead.id } })).toBe(1);

      sent.length = 0;
      await runSlaCheck(org, fakeSend, sla());
      expect(sent.find((s) => s.html.includes('Kutayotgan'))).toBeUndefined(); // no repeat
    });

    it('does not alert before 15 minutes', async () => {
      const { lead } = await upsertInboundLead(org.id, {
        fullName: 'Yangi', phone: '+998977770002', source: 'TELEGRAM', channel: 'test',
      });
      await prisma.lead.update({ where: { id: lead.id }, data: { awaitingResponseSince: minutesAgo(5) } });
      sent.length = 0;
      await runSlaCheck(org, fakeSend, sla());
      expect(sent.find((s) => s.html.includes('Yangi'))).toBeUndefined();
    });

    it('a staff call stops the clock', async () => {
      const { lead } = await upsertInboundLead(org.id, {
        fullName: 'Javob berilgan', phone: '+998977770003', source: 'TELEGRAM', channel: 'test',
      });
      await prisma.lead.update({ where: { id: lead.id }, data: { awaitingResponseSince: minutesAgo(20) } });
      await prisma.leadActivity.create({
        data: { organizationId: org.id, leadId: lead.id, userId: adminUserId, type: 'CALL', message: 'Called' },
      });
      sent.length = 0;
      const r = await runSlaCheck(org, fakeSend, sla());
      expect(sent.find((s) => s.html.includes('Javob berilgan'))).toBeUndefined();
      expect(r.cleared).toBeGreaterThanOrEqual(1);
      const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
      expect(after.awaitingResponseSince).toBeNull();
    });

    it('outside work hours the alert waits', async () => {
      const { lead } = await upsertInboundLead(org.id, {
        fullName: 'Tungi', phone: '+998977770004', source: 'TELEGRAM', channel: 'test',
      });
      await prisma.lead.update({ where: { id: lead.id }, data: { awaitingResponseSince: minutesAgo(30) } });
      // 20:00 UTC = 01:00 Tashkent → outside 09:00-21:00
      const night = new Date();
      night.setUTCHours(20, 0, 0, 0);
      sent.length = 0;
      await runSlaCheck(org, fakeSend, sla({ workHours: '09:00-21:00', now: night }));
      expect(sent.find((s) => s.html.includes('Tungi'))).toBeUndefined();
      const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
      expect(after.slaAlertedAt).toBeNull();
    });
  });
});
