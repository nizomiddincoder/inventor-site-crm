/**
 * ManyChat lead webhook (POST /api/leads + X-Webhook-Secret) against a real DB.
 * Run: TEST_E2E=1 npm test   (use a throwaway database, never the live one)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';

const RUN_E2E = process.env.TEST_E2E === '1';
const SECRET = process.env.LEAD_WEBHOOK_SECRET!;
const SLUG = process.env.LEAD_WEBHOOK_ORG_SLUG!;

let server: Server | null = null;
let baseUrl = '';
let orgId = '';

async function post(body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}/api/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

describe.skipIf(!RUN_E2E)('ManyChat lead webhook', () => {
  beforeAll(async () => {
    await prisma.organization.deleteMany({ where: { slug: SLUG, leads: { none: {} } } });
    const org = await prisma.organization.create({ data: { name: 'E2E Webhook', slug: SLUG } });
    orgId = org.id;
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (orgId) {
      await prisma.activityLog.deleteMany({ where: { organizationId: orgId } });
      await prisma.notification.deleteMany({ where: { organizationId: orgId } });
      await prisma.leadActivity.deleteMany({ where: { organizationId: orgId } });
      await prisma.lead.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } });
    }
    server?.close();
    await prisma.$disconnect();
  });

  it('without the header falls through to JWT auth (401)', async () => {
    const r = await post({ phone: '901234567' });
    expect(r.status).toBe(401);
  });

  it('rejects a wrong secret', async () => {
    const r = await post({ phone: '901234567' }, { 'X-Webhook-Secret': 'wrong' });
    expect(r.status).toBe(401);
    expect(await prisma.lead.count({ where: { organizationId: orgId } })).toBe(0);
  });

  it('rejects an invalid phone with 422', async () => {
    const r = await post({ first_name: 'Ali', phone: '12345' }, { 'X-Webhook-Secret': SECRET });
    expect(r.status).toBe(422);
    expect(r.json.errors[0].field).toBe('phone');
  });

  it('creates a lead with a normalized phone and campaign', async () => {
    const r = await post(
      { first_name: 'Ali', last_name: 'Valiyev', phone: '90 123 45 67', source: 'instagram', campaign: 'Oktabr IELTS' },
      { 'X-Webhook-Secret': SECRET }
    );
    expect(r.status).toBe(201);
    expect(r.json.data.created).toBe(true);
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: r.json.data.leadId } });
    expect(lead).toMatchObject({
      organizationId: orgId,
      fullName: 'Ali Valiyev',
      phone: '+998901234567',
      source: 'INSTAGRAM',
      campaign: 'Oktabr IELTS',
      status: 'NEW',
    });
  });

  it('updates the existing lead instead of creating a duplicate (also for free-form stored phones)', async () => {
    const r = await post(
      { first_name: 'Ali', phone: '+998 (90) 123-45-67', campaign: 'Noyabr' },
      { 'X-Webhook-Secret': SECRET }
    );
    expect(r.status).toBe(200);
    expect(r.json.data.created).toBe(false);
    expect(await prisma.lead.count({ where: { organizationId: orgId } })).toBe(1);
    const lead = await prisma.lead.findFirstOrThrow({ where: { organizationId: orgId } });
    expect(lead.campaign).toBe('Noyabr');
    expect(lead.fullName).toBe('Ali Valiyev'); // manager-curated name is kept
  });

  it('reopens a LOST lead', async () => {
    const lead = await prisma.lead.findFirstOrThrow({ where: { organizationId: orgId } });
    await prisma.lead.update({ where: { id: lead.id }, data: { status: 'LOST', lostReason: 'Qimmat' } });
    const r = await post({ phone: '998901234567' }, { 'X-Webhook-Secret': SECRET });
    expect(r.status).toBe(200);
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after.status).toBe('NEW');
    expect(after.lostReason).toBeNull();
  });

  it('does not create duplicates under concurrent requests', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        post({ first_name: 'Vali', phone: '+998935554433' }, { 'X-Webhook-Secret': SECRET })
      )
    );
    expect(results.filter((r) => r.json.data?.created === true)).toHaveLength(1);
    expect(await prisma.lead.count({ where: { organizationId: orgId, phone: '+998935554433' } })).toBe(1);
  });
});
