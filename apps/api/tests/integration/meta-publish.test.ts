/**
 * Stage 6: Instagram webhook (signature, DM → lead + conversation, comments + auto DM),
 * reply within the 24 h window, content publishing (site / Telegram channel / Instagram),
 * token watch. Meta Graph API and Telegram are local stubs. Real DB: TEST_E2E=1.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import http, { type Server } from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { env } from '../../src/config/env';
import { runPublisher } from '../../src/lib/post-publisher';
import { checkMetaToken } from '../../src/lib/meta';
import { phoneFromText } from '../../src/modules/meta/meta.routes';

const RUN_E2E = process.env.TEST_E2E === '1';
const SECRET = 'test-app-secret-0123456789';
const IG = '17841400000000001';

let server: Server | null = null;
let stub: Server | null = null;
let baseUrl = '';
const stamp = Date.now();
const slug = `e2e-meta-${stamp}`;
let orgId = '';
let adminToken = '';
let operatorToken = '';
const graphCalls: { method: string; path: string; body: any }[] = [];
const tgCalls: { method: string; body: any }[] = [];
let tokenExpiresAt = Math.floor(Date.now() / 1000) + 60 * 86400;

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

async function hook(payload: unknown, secret = SECRET) {
  const raw = JSON.stringify(payload);
  const sig = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  const res = await fetch(`${baseUrl}/api/meta/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body: raw });
  return res.status;
}

const dm = (sender: string, mid: string, text: string) => ({
  object: 'instagram',
  entry: [{ id: IG, time: Date.now(), messaging: [{ sender: { id: sender }, recipient: { id: IG }, timestamp: Date.now(), message: { mid, text } }] }],
});

describe.skipIf(!RUN_E2E)('Instagram + content publishing', () => {
  beforeAll(async () => {
    stub = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const url = new URL(req.url!, 'http://x');
        const body = raw ? JSON.parse(raw) : null;
        res.setHeader('Content-Type', 'application/json');
        const send = (o: unknown, status = 200) => {
          res.statusCode = status;
          res.end(JSON.stringify(o));
        };
        if (url.pathname.startsWith('/bot')) {
          const method = url.pathname.split('/').pop()!;
          tgCalls.push({ method, body });
          return send({ ok: true, result: { message_id: 77 } });
        }
        const path = url.pathname.replace(/^\/graph\//, '');
        graphCalls.push({ method: req.method!, path, body });
        if (path === 'debug_token') return send({ data: { is_valid: true, expires_at: tokenExpiresAt } });
        if (path === IG && req.method === 'GET') return send({ username: 'inventor_test' });
        if (path === 'igsid-1' || path === 'igsid-2') return send({ name: 'Insta Mijoz', username: 'insta_mijoz' });
        if (path === 'me/messages') {
          if (body?.recipient?.id === 'igsid-closed') return send({ error: { message: 'Outside of allowed window', code: 10 } }, 400);
          return send({ recipient_id: 'x', message_id: `mid.out.${graphCalls.length}` });
        }
        if (path.endsWith('/replies')) return send({ id: 'reply-1' });
        if (path === `${IG}/media`) return send({ id: body?.media_type === 'CAROUSEL' ? 'container-car' : `container-${graphCalls.length}` });
        if (path.startsWith('container-')) return send({ status_code: 'FINISHED' });
        if (path === `${IG}/media_publish`) return send({ id: 'media-1' });
        if (path === 'media-1') return send({ permalink: 'https://www.instagram.com/p/TEST/' });
        return send({ error: { message: `unknown ${path}` } }, 404);
      });
    });
    await new Promise<void>((r) => stub!.listen(0, '127.0.0.1', () => r()));
    const root = `http://127.0.0.1:${(stub.address() as { port: number }).port}`;
    Object.assign(env as Record<string, unknown>, {
      META_GRAPH_ROOT: `${root}/graph`,
      META_APP_ID: '1234567890',
      META_APP_SECRET: SECRET,
      META_PAGE_ACCESS_TOKEN: 'EAAB-test-page-token-0000000000',
      INSTAGRAM_BUSINESS_ID: IG,
      META_WEBHOOK_VERIFY_TOKEN: 'verify-me-123',
      META_ORG_SLUG: slug,
      SITE_ORG_SLUG: slug,
      SITE_URL: 'https://inventor.example',
      TELEGRAM_API_ROOT: root,
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN_FOR_STUB_xxxxxxxxxxxxxxxxx',
      TELEGRAM_LEADS_CHAT_ID: undefined,
    });
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
    const org = await prisma.organization.create({ data: { name: 'E2E Meta', slug } });
    orgId = org.id;
    const passwordHash = await bcrypt.hash('Test1234!x', 10);
    for (const [key, role] of [['admin', 'MANAGER'], ['op', 'OPERATOR']] as const) {
      const email = `e2e-meta-${key}-${stamp}@test.example`;
      await prisma.user.create({ data: { organizationId: orgId, fullName: `E2E ${key}`, email, passwordHash, role } });
      const res = await call('POST', '/auth/login', undefined, { email, password: 'Test1234!x' });
      if (key === 'admin') adminToken = res.json.data.accessToken;
      else operatorToken = res.json.data.accessToken;
    }
    await prisma.broadcastChannel.create({ data: { organizationId: orgId, chatId: BigInt(`-100${stamp}`.slice(0, 16)), title: 'Inventor kanal', type: 'channel' } });
  });

  afterAll(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    await new Promise<void>((r) => (stub ? stub.close(() => r()) : r()));
  });

  it('webhook subscription check needs the verify token', async () => {
    const ok = await fetch(`${baseUrl}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=verify-me-123&hub.challenge=4242`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('4242');
    expect((await fetch(`${baseUrl}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status).toBe(403);
  });

  it('rejects events without a valid signature', async () => {
    expect(await hook(dm('igsid-1', 'mid.bad', 'salom'), 'wrong-secret')).toBe(401);
    const res = await fetch(`${baseUrl}/api/meta/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(401);
    expect(await prisma.conversation.count({ where: { organizationId: orgId } })).toBe(0);
  });

  it('Direct message → Instagram lead + conversation; re-delivery is ignored', async () => {
    expect(await hook(dm('igsid-1', 'mid.1', 'Salom, kurslar narxi qancha?'))).toBe(200);
    expect(await hook(dm('igsid-1', 'mid.1', 'Salom, kurslar narxi qancha?'))).toBe(200);
    const lead = await prisma.lead.findFirstOrThrow({ where: { organizationId: orgId, instagramUserId: 'igsid-1' } });
    expect(lead.source).toBe('INSTAGRAM');
    expect(lead.instagramUsername).toBe('insta_mijoz');
    expect(lead.awaitingResponseSince).not.toBeNull();
    const conv = await prisma.conversation.findFirstOrThrow({ where: { organizationId: orgId, channel: 'INSTAGRAM_DM' }, include: { messages: true } });
    expect(conv.leadId).toBe(lead.id);
    expect(conv.messages).toHaveLength(1);
    expect(conv.unreadCount).toBe(1);
  });

  it('a phone written later goes onto the same lead (and merges with a lead that has that phone)', async () => {
    const existing = await prisma.lead.create({ data: { organizationId: orgId, fullName: 'Saytdan Ali', phone: '+998907776655', source: 'WEBSITE' } });
    expect(await hook(dm('igsid-2', 'mid.2', 'Raqamim 90 777 66 55'))).toBe(200);
    const linked = await prisma.lead.findUniqueOrThrow({ where: { id: existing.id } });
    expect(linked.instagramUserId).toBe('igsid-2');
    expect(await prisma.lead.count({ where: { organizationId: orgId, instagramUserId: 'igsid-2' } })).toBe(1);
    expect(phoneFromText('tel: +998 (91) 234-56-78')).toBe('+998912345678');
    expect(phoneFromText('2 ta kurs bor')).toBeNull();
  });

  it('operator replies from the inbox through Instagram; the 24 h window closes replies', async () => {
    const conv = await prisma.conversation.findFirstOrThrow({ where: { organizationId: orgId, externalId: 'igsid-1' } });
    const res = await call('POST', `/inbox/${conv.id}/reply`, operatorToken, { text: 'Assalomu alaykum! Narxlar saytda.' });
    expect(res.status).toBe(201);
    const sent = graphCalls.find((c) => c.path === 'me/messages' && c.body.recipient.id === 'igsid-1');
    expect(sent?.body.message.text).toBe('Assalomu alaykum! Narxlar saytda.');
    expect((await prisma.lead.findFirstOrThrow({ where: { id: conv.leadId! } })).awaitingResponseSince).toBeNull();

    await prisma.conversation.update({ where: { id: conv.id }, data: { lastInboundAt: new Date(Date.now() - 25 * 3600_000) } });
    const list = await call('GET', `/inbox?channel=INSTAGRAM_DM`, operatorToken);
    expect(list.json.data.items.find((c: any) => c.id === conv.id).replyBlocked).toBe('IG_WINDOW_CLOSED');
    expect((await call('POST', `/inbox/${conv.id}/reply`, operatorToken, { text: 'kech' })).status).toBe(409);
  });

  it('comment → conversation + automatic private reply from the template', async () => {
    await prisma.messageTemplate.create({ data: { organizationId: orgId, code: 'IG_COMMENT_AUTOREPLY', name: 'Izohga javob', body: 'Salom {username}! Batafsil ma’lumotni Direct’ga yubordik.' } });
    const payload = {
      object: 'instagram',
      entry: [{ id: IG, time: Date.now(), changes: [{ field: 'comments', value: { id: 'cmt-1', text: 'Narxi?', from: { id: 'igsid-9', username: 'qiziquvchi' }, media: { id: 'media-x' } } }] }],
    };
    expect(await hook(payload)).toBe(200);
    expect(await hook(payload)).toBe(200); // retry: no second DM
    const conv = await prisma.conversation.findFirstOrThrow({ where: { organizationId: orgId, channel: 'INSTAGRAM_COMMENT', externalId: 'cmt-1' }, include: { messages: true } });
    expect(conv.messages.filter((m) => m.direction === 'IN')).toHaveLength(1);
    expect(conv.messages.find((m) => m.direction === 'OUT')?.status).toBe('SENT');
    const dms = graphCalls.filter((c) => c.path === 'me/messages' && c.body.recipient.comment_id === 'cmt-1');
    expect(dms).toHaveLength(1);
    expect(dms[0]!.body.message.text).toBe('Salom @qiziquvchi! Batafsil ma’lumotni Direct’ga yubordik.');
    // public answer under the comment from the inbox
    expect((await call('POST', `/inbox/${conv.id}/reply`, adminToken, { text: 'Javob Direct’da' })).status).toBe(201);
    expect(graphCalls.some((c) => c.path === 'cmt-1/replies' && c.body.message === 'Javob Direct’da')).toBe(true);
  });

  it('scheduled post goes live and is sent to the Telegram channel and Instagram (carousel)', async () => {
    const res = await call('POST', '/site/posts', adminToken, {
      title: 'Yangi guruh ochildi',
      body: '<p>Frontend kursi — <b>yangi guruh</b>.</p><ul><li>Kechki</li></ul>',
      images: ['/uploads/a.jpg', '/uploads/b.jpg'],
      status: 'SCHEDULED',
      publishAt: new Date(Date.now() - 1000).toISOString(),
      channels: ['SITE', 'TELEGRAM', 'INSTAGRAM'],
      instagramMediaType: 'CAROUSEL',
    });
    expect(res.status).toBe(201);
    await runPublisher();
    const post = await prisma.post.findUniqueOrThrow({ where: { id: res.json.data.id }, include: { deliveries: true } });
    expect(post.status).toBe('PUBLISHED');
    const tg = post.deliveries.find((d) => d.channel === 'TELEGRAM');
    const ig = post.deliveries.find((d) => d.channel === 'INSTAGRAM');
    expect(tg?.status).toBe('SENT');
    expect(ig?.status).toBe('SENT');
    expect(ig?.url).toBe('https://www.instagram.com/p/TEST/');
    const photo = tgCalls.find((c) => c.method === 'sendPhoto');
    expect(photo?.body.photo).toBe('https://inventor.example/uploads/a.jpg');
    expect(photo?.body.caption).toContain('<b>Yangi guruh ochildi</b>');
    expect(photo?.body.caption).toContain('https://inventor.example/yangiliklar/');
    const children = graphCalls.filter((c) => c.path === `${IG}/media` && c.body.is_carousel_item);
    expect(children.map((c) => c.body.image_url)).toEqual(['https://inventor.example/uploads/a.jpg', 'https://inventor.example/uploads/b.jpg']);
    // nothing is sent twice
    await runPublisher();
    expect(tgCalls.filter((c) => c.method === 'sendPhoto')).toHaveLength(1);
  });

  it('a post without a public image fails on Instagram, can be retried', async () => {
    const res = await call('POST', '/site/posts', adminToken, { title: 'Matnli post', body: 'Faqat matn', status: 'PUBLISHED', channels: ['SITE', 'INSTAGRAM'] });
    await runPublisher();
    const d = await prisma.postDelivery.findFirstOrThrow({ where: { postId: res.json.data.id } });
    expect(d.status).toBe('FAILED');
    expect(d.error).toMatch(/image/i);
    const retry = await call('POST', `/site/posts/${res.json.data.id}/deliveries/instagram/retry`, adminToken);
    expect(retry.status).toBe(200);
    expect(retry.json.data.status).toBe('FAILED');
  });

  it('token watch: expiry within 7 days warns the Admins once', async () => {
    tokenExpiresAt = Math.floor(Date.now() / 1000) + 3 * 86400;
    const s = await checkMetaToken();
    expect(s?.status).toBe('WARNING');
    expect(s?.igUsername).toBe('inventor_test');
    await checkMetaToken();
    const notes = await prisma.notification.count({ where: { organizationId: orgId, title: 'Instagram tokeni tugayapti' } });
    expect(notes).toBe(1); // one admin, one warning (not repeated within 20 h)
    const status = await call('GET', '/integrations/meta/status', adminToken);
    expect(status.json.data.status).toBe('WARNING');
  });
});
