/**
 * Inbound lead rules shared by the website form / ManyChat / Instagram (lib/inbound-lead.ts)
 * and the operator lead scope (lib/lead-scope.ts). Real DB: TEST_E2E=1.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { upsertInboundLead, NO_PHONE } from '../../src/lib/inbound-lead';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let baseUrl = '';
let orgId = '';
const tokens: Record<string, string> = {};
const userIds: Record<string, string> = {};

async function api(path: string, token: string): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

describe.skipIf(!RUN_E2E)('inbound leads & operator scope', () => {
  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
    const stamp = Date.now();
    const org = await prisma.organization.create({ data: { name: `E2E site ${stamp}`, slug: `e2e-site-${stamp}` } });
    orgId = org.id;
    const passwordHash = await bcrypt.hash('Test1234!x', 10);
    for (const [key, role] of [
      ['admin', 'MANAGER'],
      ['op1', 'OPERATOR'],
      ['op2', 'OPERATOR'],
    ] as const) {
      const email = `e2e-site-${key}-${stamp}@test.example`;
      const u = await prisma.user.create({ data: { organizationId: orgId, fullName: key, email, passwordHash, role } });
      userIds[key] = u.id;
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Test1234!x' }),
      });
      tokens[key] = ((await res.json()) as any).data.accessToken;
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  it('one phone = one lead, whatever the format and channel', async () => {
    const a = await upsertInboundLead(orgId, { fullName: 'Ali Valiyev', phone: '90 111 22 33', source: 'WEBSITE', channel: 'Website', utm: { source: 'google' } });
    const b = await upsertInboundLead(orgId, { fullName: 'Ali', phone: '+998901112233', source: 'TELEGRAM', channel: 'Telegram bot' });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.lead.id).toBe(a.lead.id);
    expect(b.lead.fullName).toBe('Ali Valiyev'); // manager-visible name kept
    expect(b.lead.source).toBe('WEBSITE'); // first source kept
    expect(await prisma.lead.count({ where: { organizationId: orgId, phone: { contains: '901112233' } } })).toBe(1);
    const notes = await prisma.leadActivity.count({ where: { leadId: a.lead.id, type: 'NOTE' } });
    expect(notes).toBe(1); // the repeat request is logged
  });

  it('concurrent requests for the same phone do not create two leads', async () => {
    await Promise.all(
      [1, 2, 3, 4].map((i) => upsertInboundLead(orgId, { fullName: `Parallel ${i}`, phone: '+998 93 444 55 66', source: 'WEBSITE', channel: 'Website' }))
    );
    expect(await prisma.lead.count({ where: { organizationId: orgId, phone: '+998934445566' } })).toBe(1);
  });

  it('a lost lead coming back is reopened', async () => {
    const first = await upsertInboundLead(orgId, { fullName: 'Lost One', phone: '+998915556677', source: 'WEBSITE', channel: 'Website' });
    await prisma.lead.update({ where: { id: first.lead.id }, data: { status: 'LOST' } });
    const again = await upsertInboundLead(orgId, { fullName: 'Lost One', phone: '915556677', source: 'INSTAGRAM', channel: 'Instagram Direct' });
    expect(again.reopened).toBe(true);
    expect(again.lead.status).toBe('NEW');
  });

  it('Instagram lead without a phone is matched by IG id, then gets the phone', async () => {
    const dm = await upsertInboundLead(orgId, { fullName: '@kokand_girl', source: 'INSTAGRAM', channel: 'Instagram Direct', instagramUserId: 'igsid-1' });
    expect(dm.lead.phone).toBe(NO_PHONE);
    const again = await upsertInboundLead(orgId, { fullName: '@kokand_girl', phone: '+998977778899', source: 'INSTAGRAM', channel: 'Instagram Direct', instagramUserId: 'igsid-1' });
    expect(again.created).toBe(false);
    expect(again.lead.id).toBe(dm.lead.id);
    expect(again.lead.phone).toBe('+998977778899');
  });

  it('operators see only their own and unassigned leads; admins see all', async () => {
    const mk = (name: string, phone: string, assignedToId: string | null) =>
      prisma.lead.create({ data: { organizationId: orgId, fullName: name, phone, assignedToId } });
    const mine = await mk('Op1 lead', '+998900000001', userIds.op1!);
    const other = await mk('Op2 lead', '+998900000002', userIds.op2!);
    const free = await mk('Free lead', '+998900000003', null);

    const ids = (r: { json: any }) => new Set((r.json.data as { id: string }[]).map((l) => l.id));
    const op1List = ids(await api('/api/leads?limit=100', tokens.op1!));
    expect(op1List.has(mine.id)).toBe(true);
    expect(op1List.has(free.id)).toBe(true);
    expect(op1List.has(other.id)).toBe(false);

    expect((await api(`/api/leads/${other.id}`, tokens.op1!)).status).toBe(404);
    expect((await api(`/api/leads/${mine.id}`, tokens.op1!)).status).toBe(200);

    const adminList = ids(await api('/api/leads?limit=100', tokens.admin!));
    for (const l of [mine, other, free]) expect(adminList.has(l.id)).toBe(true);

    const search = await api('/api/search?q=Op2', tokens.op1!);
    expect(JSON.stringify(search.json)).not.toContain(other.id);
  });
});
