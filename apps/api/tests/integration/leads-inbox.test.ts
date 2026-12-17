/**
 * Stage 5: website application form, Telegram inbox (operator scope, reply through the bot),
 * one-time Telegram link for students. Real DB: TEST_E2E=1. Telegram is a local stub.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import http, { type Server } from 'node:http';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { env } from '../../src/config/env';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let tgStub: Server | null = null;
let baseUrl = '';
const stamp = Date.now();
const slug = `e2e-leads-${stamp}`;
let orgId = '';
let courseId = '';
let moduleId = '';
const tokens: Record<string, string> = {};
const userIds: Record<string, string> = {};
const tgSent: { chat_id: string; text: string }[] = [];

async function call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

/** Each test uses its own fake client IP so the per-IP form limit does not interfere. */
let ipSeq = 1;
const form = (body: Record<string, unknown>, ip = `10.0.0.${ipSeq++}`) => call('POST', '/public/leads', undefined, body, { 'X-Forwarded-For': ip });

describe.skipIf(!RUN_E2E)('leads from the website, inbox, Telegram link', () => {
  beforeAll(async () => {
    // Telegram Bot API stub: chat 666 "blocked the bot"
    tgStub = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        res.setHeader('Content-Type', 'application/json');
        if (String(body.chat_id) === '666') {
          res.statusCode = 403;
          res.end(JSON.stringify({ ok: false, description: 'Forbidden: bot was blocked by the user' }));
          return;
        }
        tgSent.push({ chat_id: String(body.chat_id), text: body.text });
        res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
      });
    });
    await new Promise<void>((r) => tgStub!.listen(0, '127.0.0.1', () => r()));
    const e = env as Record<string, unknown>;
    e.TELEGRAM_API_ROOT = `http://127.0.0.1:${(tgStub.address() as { port: number }).port}`;
    e.TELEGRAM_BOT_TOKEN = '123456:TEST_TOKEN_FOR_STUB_xxxxxxxxxxxxxxxxx';
    e.TELEGRAM_LEADS_CHAT_ID = '-100500';
    e.SITE_ORG_SLUG = slug;

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
    const org = await prisma.organization.create({ data: { name: 'E2E Leads', slug, botUsername: 'e2e_test_bot' } });
    orgId = org.id;
    const course = await prisma.course.create({ data: { organizationId: orgId, name: 'Frontend', slug: 'frontend', showOnSite: true, price: 0 } });
    courseId = course.id;
    moduleId = (await prisma.courseModule.create({ data: { organizationId: orgId, courseId, name: 'HTML', position: 0 } })).id;
    const passwordHash = await bcrypt.hash('Test1234!x', 10);
    for (const [key, role] of [['admin', 'MANAGER'], ['rahbar', 'ORG_ADMIN'], ['op1', 'OPERATOR'], ['op2', 'OPERATOR']] as const) {
      const email = `e2e-li-${key}-${stamp}@test.example`;
      const u = await prisma.user.create({ data: { organizationId: orgId, fullName: `E2E ${key}`, email, passwordHash, role } });
      userIds[key] = u.id;
      const res = await call('POST', '/auth/login', undefined, { email, password: 'Test1234!x' });
      tokens[key] = res.json.data.accessToken;
    }
  });

  afterAll(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    await new Promise<void>((r) => (tgStub ? tgStub.close(() => r()) : r()));
  });

  it('website form creates a lead with course, module, UTM and page, and alerts sales on Telegram', async () => {
    const res = await form({
      fullName: 'Ali <b>Valiyev</b>',
      phone: '90 123-45-67',
      courseSlug: 'frontend',
      moduleId,
      comment: 'Kechki guruh bormi?',
      utm: { source: 'instagram', medium: 'cpc', campaign: 'yanvar', evil: 'x' },
      landingPage: '/kurslar/frontend',
      lang: 'ru',
    });
    expect(res.status).toBe(201);
    const lead = await prisma.lead.findFirstOrThrow({ where: { organizationId: orgId, phone: '+998901234567' }, include: { activities: true } });
    expect(lead.fullName).toBe('Ali Valiyev'); // tags stripped
    expect(lead.source).toBe('WEBSITE');
    expect(lead.courseId).toBe(courseId);
    expect(lead.courseModuleId).toBe(moduleId);
    expect(lead.utm).toEqual({ source: 'instagram', medium: 'cpc', campaign: 'yanvar' });
    expect(lead.landingPage).toBe('/kurslar/frontend');
    expect(lead.preferredLang).toBe('ru');
    expect(lead.awaitingResponseSince).not.toBeNull();
    expect(lead.activities.some((a) => a.type === 'CLIENT' && a.message === 'Kechki guruh bormi?')).toBe(true);
    await new Promise((r) => setTimeout(r, 300)); // alert is fire-and-forget
    expect(tgSent.some((m) => m.chat_id === '-100500' && m.text.includes('Yangi ariza') && m.text.includes('Frontend / HTML'))).toBe(true);
  });

  it('the same phone again is a repeat request on the same lead, not a duplicate', async () => {
    const res = await form({ fullName: 'Ali', phone: '+998 (90) 123 45 67', comment: 'Yana savol' });
    expect(res.status).toBe(201);
    expect(await prisma.lead.count({ where: { organizationId: orgId, deletedAt: null } })).toBe(1);
    const acts = await prisma.leadActivity.findMany({ where: { organizationId: orgId } });
    expect(acts.some((a) => a.message.startsWith('Website: repeat request'))).toBe(true);
  });

  it('honeypot: looks accepted, nothing stored', async () => {
    const before = await prisma.lead.count({ where: { organizationId: orgId } });
    const res = await form({ fullName: 'Spam Bot', phone: '+998931112233', website: 'http://spam.example' });
    expect(res.status).toBe(201);
    expect(await prisma.lead.count({ where: { organizationId: orgId } })).toBe(before);
  });

  it('rejects a bad phone and an empty name', async () => {
    expect((await form({ fullName: 'Ali', phone: '12345' })).status).toBe(422);
    expect((await form({ fullName: ' ', phone: '+998901112233' })).status).toBe(422);
    expect((await form({ fullName: 'Ali', phone: '+7 916 123 45 67' })).status).toBe(422); // Uzbek numbers only
  });

  it('per-IP rate limit', async () => {
    const ip = '10.9.9.9';
    let last = 0;
    for (let i = 0; i < 8; i++) last = (await form({ fullName: `Rate ${i}`, phone: `+99890000000${i}` }, ip)).status;
    expect(last).toBe(429);
  });

  it('inbox: operators see their own and unassigned leads only; Rahbar has no inbox', async () => {
    const mine = await prisma.lead.create({ data: { organizationId: orgId, fullName: 'Mine', phone: '+998911111111', assignedToId: userIds.op1 } });
    const other = await prisma.lead.create({ data: { organizationId: orgId, fullName: 'Other', phone: '+998922222222', assignedToId: userIds.op2 } });
    for (const [lead, chat] of [[mine, '1001'], [other, '1002']] as const) {
      await prisma.conversation.create({
        data: {
          organizationId: orgId, channel: 'TELEGRAM', externalId: chat, leadId: lead.id, unreadCount: 1, lastInboundAt: new Date(),
          messages: { create: { organizationId: orgId, direction: 'IN', text: `salom ${lead.fullName}`, externalId: `m${chat}` } },
        },
      });
    }
    const op1 = await call('GET', '/inbox', tokens.op1);
    expect(op1.status).toBe(200);
    const names = op1.json.data.items.map((c: any) => c.lead?.fullName);
    expect(names).toContain('Mine');
    expect(names).not.toContain('Other');
    const otherConv = await prisma.conversation.findFirstOrThrow({ where: { organizationId: orgId, externalId: '1002' } });
    expect((await call('GET', `/inbox/${otherConv.id}`, tokens.op1)).status).toBe(404);
    expect((await call('GET', '/inbox', tokens.admin)).json.data.items.length).toBeGreaterThanOrEqual(2);
    expect((await call('GET', '/inbox', tokens.rahbar)).status).toBe(403);
  });

  it('reply goes out through the bot, is stored, clears unread and stops the lead SLA', async () => {
    const conv = await prisma.conversation.findFirstOrThrow({ where: { organizationId: orgId, externalId: '1001' } });
    await prisma.lead.update({ where: { id: conv.leadId! }, data: { awaitingResponseSince: new Date() } });
    const detail = await call('GET', `/inbox/${conv.id}`, tokens.op1);
    expect(detail.json.data.messages.map((m: any) => m.text)).toEqual(['salom Mine']);
    const res = await call('POST', `/inbox/${conv.id}/reply`, tokens.op1, { text: 'Assalomu alaykum! <Kurs> haqida' });
    expect(res.status).toBe(201);
    expect(tgSent.some((m) => m.chat_id === '1001' && m.text === 'Assalomu alaykum! &lt;Kurs&gt; haqida')).toBe(true);
    const after = await prisma.conversation.findUniqueOrThrow({ where: { id: conv.id }, include: { messages: true, lead: true } });
    expect(after.unreadCount).toBe(0);
    expect(after.messages.find((m) => m.direction === 'OUT')?.status).toBe('SENT');
    expect(after.lead?.awaitingResponseSince).toBeNull();
  });

  it('a reply that Telegram refuses is kept as FAILED', async () => {
    const lead = await prisma.lead.create({ data: { organizationId: orgId, fullName: 'Blocked', phone: '+998933333333' } });
    const conv = await prisma.conversation.create({ data: { organizationId: orgId, channel: 'TELEGRAM', externalId: '666', leadId: lead.id } });
    const res = await call('POST', `/inbox/${conv.id}/reply`, tokens.admin, { text: 'salom' });
    expect(res.status).toBe(502);
    const msg = await prisma.conversationMessage.findFirstOrThrow({ where: { conversationId: conv.id } });
    expect(msg.status).toBe('FAILED');
  });

  it('student Telegram link: one-time t.me link, only the hash is stored', async () => {
    const student = await prisma.student.create({ data: { organizationId: orgId, fullName: 'Talaba Bir', phone: '+998944444444' } });
    const res = await call('POST', `/students/${student.id}/telegram-link`, tokens.admin);
    expect(res.status).toBe(201);
    const url: string = res.json.data.url;
    expect(url).toMatch(/^https:\/\/t\.me\/e2e_test_bot\?start=link_[A-Za-z0-9_-]{32}$/);
    const token = url.split('link_')[1]!;
    const rows = await prisma.telegramLinkToken.findMany({ where: { studentId: student.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toContain(token);
    // a new link replaces the unused one
    await call('POST', `/students/${student.id}/telegram-link`, tokens.admin);
    expect(await prisma.telegramLinkToken.count({ where: { studentId: student.id } })).toBe(1);
    expect((await call('POST', `/students/${student.id}/telegram-link`, tokens.rahbar)).status).not.toBe(500);
  });
});
