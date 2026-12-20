/**
 * CRM → Settings → Integrations: who may change installation-wide settings, that a saved value
 * overrides the environment, that secrets are encrypted and never listed. Real DB: TEST_E2E=1.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app';
import { env } from '../../src/config/env';
import { prisma } from '../../src/lib/prisma';

const RUN_E2E = process.env.TEST_E2E === '1';
const mutableEnv = env as unknown as Record<string, unknown>;

let server: Server | null = null;
let baseUrl = '';
const tokens: Record<string, string> = {};
let previousSlug: unknown;

async function call(method: string, path: string, token: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

describe.skipIf(!RUN_E2E)('integration settings', () => {
  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
    const stamp = Date.now();
    const main = await prisma.organization.create({ data: { name: `E2E main ${stamp}`, slug: `e2e-main-${stamp}` } });
    const other = await prisma.organization.create({ data: { name: `E2E other ${stamp}`, slug: `e2e-other-${stamp}` } });
    previousSlug = mutableEnv.SITE_ORG_SLUG;
    mutableEnv.SITE_ORG_SLUG = main.slug;
    const passwordHash = await bcrypt.hash('Test1234!x', 10);
    for (const [key, org, role] of [
      ['rahbar', main, 'ORG_ADMIN'],
      ['admin', main, 'MANAGER'],
      ['otherRahbar', other, 'ORG_ADMIN'],
    ] as const) {
      const email = `e2e-ss-${key}-${stamp}@test.example`;
      await prisma.user.create({ data: { organizationId: org.id, fullName: `E2E ${key}`, email, passwordHash, role } });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Test1234!x' }),
      });
      tokens[key] = ((await res.json()) as any).data.accessToken;
    }
  });

  afterAll(async () => {
    await prisma.systemSetting.deleteMany({ where: { key: { in: ['LEAD_SLA_MINUTES', 'LEAD_WEBHOOK_SECRET', 'META_PAGE_ACCESS_TOKEN'] } } });
    if (previousSlug === undefined) delete mutableEnv.SITE_ORG_SLUG;
    else mutableEnv.SITE_ORG_SLUG = previousSlug;
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  it('only the owner of the main centre may open it', async () => {
    expect((await call('GET', '/system-settings', tokens.rahbar!)).status).toBe(200);
    expect((await call('GET', '/system-settings', tokens.admin!)).status).toBe(403);
    expect((await call('GET', '/system-settings', tokens.otherRahbar!)).status).toBe(403);
    expect((await call('PUT', '/system-settings/LEAD_SLA_MINUTES', tokens.otherRahbar!, { value: '5' })).status).toBe(403);
  });

  it('a saved value overrides the environment and can be cleared', async () => {
    const before = mutableEnv.LEAD_SLA_MINUTES;
    expect((await call('PUT', '/system-settings/LEAD_SLA_MINUTES', tokens.rahbar!, { value: '20' })).status).toBe(200);
    expect(mutableEnv.LEAD_SLA_MINUTES).toBe(20);
    const list = await call('GET', '/system-settings', tokens.rahbar!);
    expect(list.json.data.find((s: any) => s.key === 'LEAD_SLA_MINUTES')).toMatchObject({ source: 'db', value: '20' });
    expect((await call('DELETE', '/system-settings/LEAD_SLA_MINUTES', tokens.rahbar!)).status).toBe(200);
    expect(mutableEnv.LEAD_SLA_MINUTES).toBe(before);
  });

  it('refuses unknown keys and invalid values', async () => {
    expect((await call('PUT', '/system-settings/JWT_SECRET', tokens.rahbar!, { value: 'x'.repeat(40) })).status).toBe(404);
    expect((await call('PUT', '/system-settings/LEAD_SLA_MINUTES', tokens.rahbar!, { value: '0' })).status).toBe(400);
    expect((await call('PUT', '/system-settings/LEAD_WEBHOOK_SECRET', tokens.rahbar!, { value: 'short' })).status).toBe(400);
  });

  it('keeps secrets encrypted and out of the list; only webhook secrets can be read back', async () => {
    const token = 'EAAB' + 'x'.repeat(40);
    expect((await call('PUT', '/system-settings/META_PAGE_ACCESS_TOKEN', tokens.rahbar!, { value: token })).status).toBe(200);
    const row = await prisma.systemSetting.findUnique({ where: { key: 'META_PAGE_ACCESS_TOKEN' } });
    expect(row?.secret).toBe(true);
    expect(row?.value).not.toContain(token);
    const list = await call('GET', '/system-settings', tokens.rahbar!);
    expect(JSON.stringify(list.json)).not.toContain(token);
    expect((await call('GET', '/system-settings/META_PAGE_ACCESS_TOKEN/reveal', tokens.rahbar!)).status).toBe(404);

    const gen = await call('POST', '/system-settings/LEAD_WEBHOOK_SECRET/generate', tokens.rahbar!);
    expect(gen.status).toBe(200);
    expect(gen.json.data.value).toHaveLength(64);
    const reveal = await call('GET', '/system-settings/LEAD_WEBHOOK_SECRET/reveal', tokens.rahbar!);
    expect(reveal.json.data.value).toBe(gen.json.data.value);
    expect(env.LEAD_WEBHOOK_SECRET).toBe(gen.json.data.value);
  });
});
