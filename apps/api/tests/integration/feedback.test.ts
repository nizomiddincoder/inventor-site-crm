/**
 * Stage 7: surveys / NPS (one-time links, low-score alert, review from a happy graduate),
 * templates, absence notices, lead SLA and next-call reminders, module-end surveys,
 * mass messages, marketing report. Telegram is a local stub. Real DB: TEST_E2E=1.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import http, { type Server } from 'node:http';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { env } from '../../src/config/env';
import { signAccessToken } from '../../src/lib/jwt';
import { absenceNotices, leadSlaAlerts, nextCallReminders, surveyTriggers } from '../../src/lib/engagement';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let stub: Server | null = null;
let baseUrl = '';
const stamp = Date.now();
const tg: { chat_id: string; text: string; reply_markup?: any }[] = [];
const ids: Record<string, string> = {};
const tokens: Record<string, string> = {};
let chatSeq = Number(String(stamp).slice(-8)) * 10;

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

const linkTokenFor = (chatId: bigint) => {
  const m = [...tg].reverse().find((x) => x.chat_id === chatId.toString() && x.reply_markup);
  return m?.reply_markup.inline_keyboard[0][0].url.split('/sorovnoma/')[1] as string;
};

describe.skipIf(!RUN_E2E)('feedback, reminders, marketing report', () => {
  beforeAll(async () => {
    stub = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        tg.push(JSON.parse(raw || '{}'));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
      });
    });
    await new Promise<void>((r) => stub!.listen(0, '127.0.0.1', () => r()));
    Object.assign(env as Record<string, unknown>, {
      TELEGRAM_API_ROOT: `http://127.0.0.1:${(stub.address() as { port: number }).port}`,
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN_FOR_STUB_xxxxxxxxxxxxxxxxx',
      TELEGRAM_LEADS_CHAT_ID: '-100777',
      SITE_URL: 'https://inventor.example',
      LEAD_SLA_MINUTES: 15,
    });
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
    const org = await prisma.organization.create({ data: { name: 'E2E Feedback', slug: `e2e-fb-${stamp}` } });
    ids.org = org.id;
    const user = async (role: string, key: string) =>
      prisma.user.create({ data: { organizationId: org.id, fullName: `U ${key}`, email: `e2e-fb-${key}-${stamp}@test.example`, passwordHash: 'x', role: role as never } });
    for (const [role, key] of [['MANAGER', 'admin'], ['ORG_ADMIN', 'rahbar'], ['OPERATOR', 'op']] as const) {
      const u = await user(role, key);
      ids[key] = u.id;
      tokens[key] = signAccessToken({ sub: u.id, email: u.email, role: role as never, organizationId: org.id });
    }
    const course = await prisma.course.create({ data: { organizationId: org.id, name: 'Frontend', price: 1 } });
    ids.course = course.id;
    await prisma.courseModule.create({ data: { organizationId: org.id, courseId: course.id, name: 'HTML/CSS', durationWeeks: 4, position: 0 } });
    await prisma.courseModule.create({ data: { organizationId: org.id, courseId: course.id, name: 'JavaScript', durationWeeks: 8, position: 1 } });
    const group = await prisma.group.create({
      data: { organizationId: org.id, courseId: course.id, name: 'FE-1', startDate: new Date(Date.now() - 30 * 86400_000), days: [1], startTime: '18:00', endTime: '20:00', status: 'ACTIVE' },
    });
    ids.group = group.id;
    for (const [key, name] of [['s1', 'Ali Valiyev'], ['s2', 'Laylo Karimova'], ['s3', 'Bek Telegramsiz']] as const) {
      const s = await prisma.student.create({ data: { organizationId: org.id, fullName: name, phone: `+99890${String(stamp).slice(-5)}${key.slice(1)}1`.slice(0, 13) } });
      ids[key] = s.id;
      await prisma.enrollment.create({ data: { organizationId: org.id, studentId: s.id, courseId: course.id, groupId: group.id, startDate: new Date(), price: 1, finalPrice: 1 } });
      if (key !== 's3') {
        const chat = BigInt(++chatSeq);
        ids[`${key}chat`] = chat.toString();
        await prisma.telegramAccount.create({ data: { organizationId: org.id, telegramUserId: chat, chatId: chat, phone: `p${chat}`, role: 'STUDENT', studentId: s.id, lang: key === 's2' ? 'ru' : null } });
      }
    }
  });

  afterAll(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    await new Promise<void>((r) => (stub ? stub.close(() => r()) : r()));
  });

  it('survey: created from the NPS template, sent to a group by Telegram link', async () => {
    const tpl = await call('GET', '/feedback/surveys/nps-template', tokens.admin);
    const created = await call('POST', '/feedback/surveys', tokens.admin, { title: '1-oy natijalari', questions: tpl.json.data, courseId: ids.course });
    expect(created.status).toBe(201);
    ids.survey = created.json.data.id;
    const sent = await call('POST', `/feedback/surveys/${ids.survey}/send`, tokens.admin, { groupIds: [ids.group] });
    expect(sent.status).toBe(200);
    expect(sent.json.data).toMatchObject({ invited: 3, delivered: 2 });
    expect(sent.json.data.noTelegram).toHaveLength(1);
    expect(sent.json.data.noTelegram[0].link).toMatch(/^https:\/\/inventor\.example\/sorovnoma\/[\w-]{24}$/);
    expect(tg.find((m) => m.chat_id === ids.s2chat)?.text).toContain('Здравствуйте, Laylo');
    // sending again does not invite twice
    expect((await call('POST', `/feedback/surveys/${ids.survey}/send`, tokens.admin, { groupIds: [ids.group] })).json.data).toMatchObject({ invited: 0, skipped: 3 });
    // only hashes are stored
    const token = linkTokenFor(BigInt(ids.s1chat!));
    expect(await prisma.surveyResponse.count({ where: { tokenHash: token } })).toBe(0);
  });

  it('public answer: validated, once; a low score alerts Admins and Rahbar at once', async () => {
    const token = linkTokenFor(BigInt(ids.s1chat!));
    const page = await call('GET', `/public/surveys/${token}`);
    expect(page.status).toBe(200);
    expect(page.json.data).toMatchObject({ title: '1-oy natijalari', submitted: false, name: 'Ali' });
    expect((await call('POST', `/public/surveys/${token}`, undefined, { answers: { nps: 11, teacher: 3 } })).status).toBe(422);
    expect((await call('POST', `/public/surveys/${token}`, undefined, { answers: { teacher: 3 } })).status).toBe(422);
    const ok = await call('POST', `/public/surveys/${token}`, undefined, { answers: { nps: 4, teacher: 2, improve: 'Darslar <b>tez</b> o‘tadi' } });
    expect(ok.status).toBe(200);
    expect((await call('POST', `/public/surveys/${token}`, undefined, { answers: { nps: 9, teacher: 5 } })).status).toBe(409);
    const r = await prisma.surveyResponse.findFirstOrThrow({ where: { studentId: ids.s1 } });
    expect(r.nps).toBe(4);
    expect((r.answers as any).improve).toBe('Darslar tez o‘tadi');
    expect(r.alertedAt).not.toBeNull();
    const notes = await prisma.notification.findMany({ where: { organizationId: ids.org, title: { startsWith: 'Past baho' } } });
    expect(notes.map((n) => n.userId).sort()).toEqual([ids.admin, ids.rahbar].sort());
    expect(tg.some((m) => m.chat_id === '-100777' && m.text.includes('NPS 4/10'))).toBe(true);
    expect((await call('GET', '/public/surveys/not-a-real-token-1234567890')).status).toBe(404);
  });

  it('a happy student who agrees leaves a review for moderation; survey shows NPS', async () => {
    const token = linkTokenFor(BigInt(ids.s2chat!));
    const res = await call('POST', `/public/surveys/${token}`, undefined, { answers: { nps: 10, teacher: 5, best: 'Mentorlar juda yaxshi tushuntiradi, loyihalar real' }, publish: true });
    expect(res.status).toBe(200);
    const t = await prisma.testimonial.findFirstOrThrow({ where: { organizationId: ids.org } });
    expect(t).toMatchObject({ status: 'PENDING', source: 'STUDENT', studentId: ids.s2, courseId: ids.course, rating: 5 });
    const detail = await call('GET', `/feedback/surveys/${ids.survey}`, tokens.admin);
    expect(detail.json.data).toMatchObject({ nps: 0, promoters: 1, detractors: 1 });
    expect(detail.json.data.responses[0].tokenHash).toBeUndefined();
    expect((await call('GET', '/feedback/surveys', tokens.rahbar)).status).toBe(403);
  });

  it('module end invites again (once per module)', async () => {
    const s = await prisma.survey.create({ data: { organizationId: ids.org, title: 'Modul yakuni', questions: [{ id: 'nps', type: 'nps', text: 'Tavsiya?', required: true }], trigger: 'MODULE_END', courseId: ids.course, status: 'ACTIVE', createdAt: new Date(Date.now() - 2 * 86400_000) } });
    const n = await surveyTriggers();
    expect(n).toBeGreaterThanOrEqual(3);
    expect(await prisma.surveyResponse.count({ where: { surveyId: s.id } })).toBe(3); // module 1 (4 weeks) ended, module 2 not yet
    await surveyTriggers();
    expect(await prisma.surveyResponse.count({ where: { surveyId: s.id } })).toBe(3);
  });

  it('templates: edit and switch off; absence notice uses it once', async () => {
    const put = await call('PUT', '/feedback/templates/ABSENCE', tokens.admin, { body: '{name}, bugun {group} darsida yo‘q edingiz ({time}).', bodyRu: '{name}, вас не было на {group} ({time}).' });
    expect(put.status).toBe(200);
    const lesson = await prisma.lesson.create({ data: { organizationId: ids.org, groupId: ids.group, date: new Date(), startTime: '18:00', endTime: '20:00' } });
    const enr = await prisma.enrollment.findFirstOrThrow({ where: { studentId: ids.s1 } });
    const a = await prisma.attendance.create({ data: { organizationId: ids.org, lessonId: lesson.id, enrollmentId: enr.id, studentId: ids.s1, status: 'ABSENT' } });
    await prisma.$executeRaw`UPDATE "Attendance" SET "updatedAt" = (${new Date(Date.now() - 20 * 60_000)}::timestamptz AT TIME ZONE 'UTC') WHERE "id" = ${a.id}`;
    expect(await absenceNotices(new Date(), ids.org)).toBe(1);
    expect(tg.some((m) => m.chat_id === ids.s1chat && m.text === 'Ali, bugun FE-1 darsida yo‘q edingiz (18:00).')).toBe(true);
    expect(await absenceNotices(new Date(), ids.org)).toBe(0);
    const list = await call('GET', '/feedback/templates', tokens.admin);
    expect(list.json.data.system.find((t: any) => t.code === 'ABSENCE')).toMatchObject({ custom: true, active: true });
    expect(list.json.data.system.find((t: any) => t.code === 'IG_COMMENT_AUTOREPLY').active).toBe(false);
  });

  it('lead SLA: 15 minutes without an answer alerts the operator once; a call stops it', async () => {
    const lead = await prisma.lead.create({ data: { organizationId: ids.org, fullName: 'Kutayotgan', phone: '+998935550011', assignedToId: ids.op, awaitingResponseSince: new Date(Date.now() - 16 * 60_000) } });
    const fresh = await prisma.lead.create({ data: { organizationId: ids.org, fullName: 'Yangi', phone: '+998935550012', awaitingResponseSince: new Date(Date.now() - 5 * 60_000) } });
    expect(await leadSlaAlerts(new Date(), ids.org)).toBe(1);
    expect(await leadSlaAlerts(new Date(), ids.org)).toBe(0);
    expect(await prisma.notification.count({ where: { userId: ids.op, entityId: lead.id } })).toBe(1);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: fresh.id } })).slaAlertedAt).toBeNull();
    const act = await call('POST', `/leads/${lead.id}/activities`, tokens.op, { type: 'CALL', message: "Qo'ng'iroq qilindi" });
    expect(act.status).toBe(201);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).awaitingResponseSince).toBeNull();
  });

  it('next call reminder, once per date', async () => {
    const lead = await prisma.lead.create({ data: { organizationId: ids.org, fullName: 'Qayta qo‘ng‘iroq', phone: '+998935550013', assignedToId: ids.op, nextContactAt: new Date(Date.now() - 60_000) } });
    expect(await nextCallReminders(new Date(), ids.org)).toBe(1);
    expect(await nextCallReminders(new Date(), ids.org)).toBe(0);
    // a new date: reminded again when it comes
    await prisma.lead.update({ where: { id: lead.id }, data: { nextContactAt: new Date(Date.now() + 2000) } });
    expect(await nextCallReminders(new Date(Date.now() + 5000), ids.org)).toBe(1);
  });

  it('mass message needs a linked Telegram for the report, then is queued for the bot', async () => {
    const body = { text: 'Ertaga darslar 1 soat kech boshlanadi', groupIds: [ids.group] };
    expect((await call('POST', '/feedback/broadcasts', tokens.admin, body)).status).toBe(409);
    const chat = BigInt(++chatSeq);
    await prisma.telegramAccount.create({ data: { organizationId: ids.org, telegramUserId: chat, chatId: chat, phone: `p${chat}`, role: 'ADMIN', userId: ids.admin } });
    const res = await call('POST', '/feedback/broadcasts', tokens.admin, body);
    expect(res.status).toBe(201);
    expect(res.json.data).toMatchObject({ status: 'SCHEDULED', contentType: 'TEXT' });
    expect((await call('POST', '/feedback/broadcasts', tokens.admin, { text: 'x y', groupIds: ['cjld2cjxh0000qzrmn831i7rn'] })).status).toBe(400);
  });

  it('marketing report: Admin and Rahbar, not operators', async () => {
    await prisma.lead.create({ data: { organizationId: ids.org, fullName: 'Saytdan', phone: '+998935550014', source: 'WEBSITE', courseId: ids.course, status: 'ENROLLED', utm: { source: 'instagram', campaign: 'qish' } } });
    const r = await call('GET', '/marketing/report', tokens.rahbar);
    expect(r.status).toBe(200);
    const d = r.json.data;
    expect(d.totals.leads).toBe(4);
    expect(d.totals.enrolled).toBe(1);
    expect(d.channels.find((c: any) => c.source === 'WEBSITE')).toMatchObject({ leads: 1, enrolled: 1, conversion: 100 });
    expect(d.utm[0]).toMatchObject({ source: 'instagram', campaign: 'qish', leads: 1 });
    expect(d.courses.find((c: any) => c.courseId === ids.course).name).toBe('Frontend');
    expect(d.operators.find((o: any) => o.userId === ids.op)).toMatchObject({ leads: 2, slaMissed: 1 });
    expect(d.nps).toMatchObject({ answers: 2, score: 0 });
    expect((await call('GET', '/marketing/report', tokens.admin)).status).toBe(200);
    expect((await call('GET', '/marketing/report', tokens.op)).status).toBe(403);
  });
});
