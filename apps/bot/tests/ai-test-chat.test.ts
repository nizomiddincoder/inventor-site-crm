import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.BOT_TOKEN_KEY = 'test-key-for-ai-test-chat-0123456789';
});
vi.mock('../src/db', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }, prisma: {} }));
vi.mock('../src/identity', () => ({ loadOrganizationById: async () => ({ id: 'org1' }), notifyManagers: async () => undefined }));
vi.mock('../src/ai/assistant', () => ({
  aiConfig: async () => ({ key: 'k' }),
  answerMessages: async () => ({ reply: 'Salom', handoff: false }),
}));

import { handleAiTest, internalKey } from '../src/ai/test-chat';
import { env } from '../src/config';

async function post(headers: Record<string, string>): Promise<{ status: number; body: unknown }> {
  const server = http.createServer((req, res) => void handleAiTest(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/internal/ai-test`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ organizationId: 'org1', messages: [{ role: 'user', content: 'Salom' }] }),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe('internal AI test endpoint', () => {
  it('refuses callers without the shared key', async () => {
    expect((await post({})).status).toBe(403);
    expect((await post({ 'x-internal-key': 'wrong' })).status).toBe(403);
  });

  it('answers the API', async () => {
    const res = await post({ 'x-internal-key': internalKey(env.BOT_TOKEN_KEY!) });
    expect(res).toEqual({ status: 200, body: { reply: 'Salom', handoff: false } });
  });
});
