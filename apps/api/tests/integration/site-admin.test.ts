/**
 * CRM "Website" section: who may do what, input cleaning (XSS), and the teacher
 * proposal → Admin approval flow. Real DB: TEST_E2E=1.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let baseUrl = '';
let orgId = '';
let courseId = '';
let otherCourseId = '';
let teacherId = '';
const tokens: Record<string, string> = {};

async function call(method: string, path: string, token: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function upload(token: string, bytes: Buffer, type: string, name: string) {
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type }), name);
  const res = await fetch(`${baseUrl}/api/site/uploads`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

describe.skipIf(!RUN_E2E)('CRM website section', () => {
  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
    const stamp = Date.now();
    const org = await prisma.organization.create({ data: { name: `E2E web ${stamp}`, slug: `e2e-web-${stamp}` } });
    orgId = org.id;
    const passwordHash = await bcrypt.hash('Test1234!x', 10);
    for (const [key, role] of [
      ['admin', 'MANAGER'],
      ['rahbar', 'ORG_ADMIN'],
      ['operator', 'OPERATOR'],
      ['teacher', 'TEACHER'],
    ] as const) {
      const email = `e2e-web-${key}-${stamp}@test.example`;
      const u = await prisma.user.create({ data: { organizationId: orgId, fullName: `E2E ${key}`, email, passwordHash, role } });
      if (key === 'teacher') {
        const t = await prisma.teacher.create({ data: { organizationId: orgId, userId: u.id, fullName: 'Karimov Bobur' } });
        teacherId = t.id;
      }
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Test1234!x' }),
      });
      tokens[key] = ((await res.json()) as any).data.accessToken;
    }
    const c1 = await prisma.course.create({ data: { organizationId: orgId, name: 'Frontend', price: 800000, slug: 'frontend' } });
    const c2 = await prisma.course.create({ data: { organizationId: orgId, name: 'Python', price: 700000 } });
    courseId = c1.id;
    otherCourseId = c2.id;
    // the teacher teaches a group of Frontend only
    await prisma.group.create({ data: { organizationId: orgId, name: 'FE-1', courseId, teacherId, startDate: new Date(), startTime: '10:00', endTime: '12:00' } });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  it('only the Admin manages the site; Rahbar and operators are kept out', async () => {
    expect((await call('GET', '/site/overview', tokens.admin!)).status).toBe(200);
    expect((await call('GET', '/site/overview', tokens.rahbar!)).status).toBe(403);
    expect((await call('GET', '/site/overview', tokens.operator!)).status).toBe(403);
    expect((await call('GET', '/site/courses', tokens.rahbar!)).status).toBe(403);
    expect((await call('PATCH', `/site/courses/${courseId}`, tokens.operator!, { showOnSite: true })).status).toBe(403);
  });

  it('a teacher sees only the self-service part', async () => {
    expect((await call('GET', '/site/me', tokens.teacher!)).status).toBe(200);
    expect((await call('GET', '/site/overview', tokens.teacher!)).status).toBe(403);
    expect((await call('GET', '/site/settings', tokens.teacher!)).status).toBe(403);
    expect((await call('GET', '/site/courses', tokens.teacher!)).status).toBe(403);
    expect((await call('PATCH', `/site/courses/${courseId}`, tokens.teacher!, { shortDescription: 'x' })).status).toBe(403);
    expect((await call('GET', '/site/revisions', tokens.teacher!)).status).toBe(403);
  });

  it('strips HTML from texts and refuses unsafe links', async () => {
    const res = await call('PATCH', `/site/courses/${courseId}`, tokens.admin!, {
      shortDescription: 'Zo‘r kurs <script>alert(1)</script><b>bold</b>',
      fullDescription: 'Birinchi <img src=x onerror=alert(1)>xatboshi\n\n- band',
      showOnSite: true,
    });
    expect(res.status).toBe(200);
    const c = await prisma.course.findUniqueOrThrow({ where: { id: courseId } });
    expect(c.shortDescription).toBe('Zo‘r kurs bold');
    expect(c.fullDescription).toBe('Birinchi xatboshi\n\n- band');
    expect(c.fullDescription).not.toMatch(/<|onerror/);

    expect((await call('PATCH', `/site/courses/${courseId}`, tokens.admin!, { imageUrl: 'javascript:alert(1)' })).status).toBe(422);
    expect((await call('PATCH', `/site/courses/${courseId}`, tokens.admin!, { imageUrl: '/uploads/../etc/passwd' })).status).toBe(422);
    expect((await call('PATCH', `/site/courses/${courseId}`, tokens.admin!, { imageUrl: '/uploads/a.webp' })).status).toBe(200);
  });

  it('a course address (slug) must be unique within the centre', async () => {
    const res = await call('PATCH', `/site/courses/${otherCourseId}`, tokens.admin!, { slug: 'frontend' });
    expect(res.status).toBe(409);
    expect((await call('PATCH', `/site/courses/${otherCourseId}`, tokens.admin!, { slug: 'Not A Slug!' })).status).toBe(422);
    expect((await call('PATCH', `/site/courses/${otherCourseId}`, tokens.admin!, { slug: 'python' })).status).toBe(200);
  });

  it('the "not filled in" widget lists what the site still lacks', async () => {
    const res = await call('GET', '/site/overview', tokens.admin!);
    const fe = res.json.data.missing.find((m: any) => m.type === 'course' && m.id === courseId);
    expect(fe.fields).toEqual(expect.arrayContaining(['price', 'curriculum', 'mentor', 'durationWeeks']));
    expect(fe.fields).not.toContain('shortDescription');
    expect(fe.fields).not.toContain('imageUrl');
  });

  it('accepts real images only', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    expect((await upload(tokens.admin!, png, 'image/png', 'a.png')).status).toBe(200);
    // a script renamed to .png
    expect((await upload(tokens.admin!, Buffer.from('<script>alert(1)</script>'), 'image/png', 'x.png')).status).toBe(400);
    expect((await upload(tokens.admin!, Buffer.from('<svg/>'), 'image/svg+xml', 'x.svg')).status).toBe(400);
    expect((await upload(tokens.operator!, png, 'image/png', 'a.png')).status).toBe(403);
  });

  it('teacher curriculum proposal → Admin approves → applied to the course', async () => {
    // not their course
    const denied = await call('POST', '/site/me/revisions', tokens.teacher!, {
      entityType: 'COURSE_CURRICULUM',
      entityId: otherCourseId,
      payload: { moduleId: null, topics: [{ title: 'Hack' }] },
    });
    expect(denied.status).toBe(403);

    const sent = await call('POST', '/site/me/revisions', tokens.teacher!, {
      entityType: 'COURSE_CURRICULUM',
      entityId: courseId,
      payload: { moduleId: null, topics: [{ title: 'HTML <b>asoslari</b>' }, { title: 'CSS' }] },
    });
    expect(sent.status).toBe(201);
    // a second proposal replaces the first pending one
    const again = await call('POST', '/site/me/revisions', tokens.teacher!, {
      entityType: 'COURSE_CURRICULUM',
      entityId: courseId,
      payload: { moduleId: null, topics: [{ title: 'HTML asoslari' }, { title: 'CSS' }, { title: 'JavaScript' }] },
    });
    expect(again.status).toBe(201);
    expect(await prisma.contentRevision.count({ where: { organizationId: orgId, status: 'PENDING' } })).toBe(1);
    // nothing changes on the site before approval
    expect(await prisma.curriculumTopic.count({ where: { courseId } })).toBe(0);

    const list = await call('GET', '/site/revisions', tokens.admin!);
    expect(list.json.data).toHaveLength(1);
    const ok = await call('POST', `/site/revisions/${again.json.data.id}/approve`, tokens.admin!);
    expect(ok.status).toBe(200);
    const topics = await prisma.curriculumTopic.findMany({ where: { courseId }, orderBy: { position: 'asc' } });
    expect(topics.map((t) => t.title)).toEqual(['HTML asoslari', 'CSS', 'JavaScript']);
    // cannot be approved twice
    expect((await call('POST', `/site/revisions/${again.json.data.id}/approve`, tokens.admin!)).status).toBe(400);
  });

  it('teacher profile proposal → approve creates a hidden mentor profile; reject keeps the note', async () => {
    const sent = await call('POST', '/site/me/revisions', tokens.teacher!, {
      entityType: 'MENTOR_PROFILE',
      payload: { title: 'Frontend developer', experienceYears: 5, bio: 'Salom <script>x</script>', photoUrl: 'javascript:1' },
    });
    expect(sent.status).toBe(422); // unsafe photo link

    const good = await call('POST', '/site/me/revisions', tokens.teacher!, {
      entityType: 'MENTOR_PROFILE',
      payload: { title: 'Frontend developer', experienceYears: 5, bio: 'Salom <script>x</script>dunyo' },
    });
    expect(good.status).toBe(201);
    expect((await call('POST', `/site/revisions/${good.json.data.id}/approve`, tokens.admin!)).status).toBe(200);
    const mentor = await prisma.mentorProfile.findFirstOrThrow({ where: { teacherId } });
    expect(mentor.fullName).toBe('Karimov Bobur');
    expect(mentor.bio).toBe('Salom dunyo');
    expect(mentor.showOnSite).toBe(false);

    const next = await call('POST', '/site/me/revisions', tokens.teacher!, { entityType: 'MENTOR_PROFILE', payload: { title: 'Team lead' } });
    const rej = await call('POST', `/site/revisions/${next.json.data.id}/reject`, tokens.admin!, { note: 'Rasm qo‘shing' });
    expect(rej.status).toBe(200);
    const me = await call('GET', '/site/me', tokens.teacher!);
    expect(me.json.data.revisions[0].status).toBe('REJECTED');
    expect(me.json.data.revisions[0].reviewNote).toBe('Rasm qo‘shing');
    expect((await prisma.mentorProfile.findFirstOrThrow({ where: { teacherId } })).title).toBe('Frontend developer');
  });

  it('mentor, testimonial, FAQ and settings CRUD stay inside the organization', async () => {
    const m = await call('POST', '/site/mentors', tokens.admin!, { fullName: 'Usmanov Ahadjon', showOnSite: true });
    expect(m.status).toBe(201);
    expect(m.json.data.slug).toBe('usmanov-ahadjon');
    const m2 = await call('POST', '/site/mentors', tokens.admin!, { fullName: 'Usmanov Ahadjon' });
    expect(m2.json.data.slug).toBe('usmanov-ahadjon-2');
    // the teacher already has a profile (approved above)
    expect((await call('POST', '/site/mentors', tokens.admin!, { fullName: 'Dup', teacherId })).status).toBe(409);
    expect((await call('PUT', `/site/courses/${courseId}/mentors`, tokens.admin!, { mentorIds: [m.json.data.id] })).status).toBe(200);

    const tm = await call('POST', '/site/testimonials', tokens.admin!, { authorName: 'Aziza', text: 'Juda <i>zo‘r</i> kurs', rating: 5, courseId });
    expect(tm.status).toBe(201);
    expect(tm.json.data.text).toBe('Juda zo‘r kurs');

    expect((await call('POST', '/site/faqs', tokens.admin!, { question: 'Sertifikat beriladimi?', answer: 'Ha' })).status).toBe(201);

    const st = await call('PUT', '/site/settings', tokens.admin!, { heroTitle: 'Kasb o‘rganing', phone: '+998 73 000 00 00', socials: { youtube: 'https://youtube.com/@x', bad: 'javascript:1' } });
    expect(st.status).toBe(200);
    expect(st.json.data.heroTitle).toBe('Kasb o‘rganing');
    expect(st.json.data.socials).toEqual({ youtube: 'https://youtube.com/@x' });

    // another centre's admin cannot touch these
    const stamp = Date.now();
    const other = await prisma.organization.create({ data: { name: `E2E other ${stamp}`, slug: `e2e-other-${stamp}` } });
    const email = `e2e-other-admin-${stamp}@test.example`;
    await prisma.user.create({ data: { organizationId: other.id, fullName: 'Other', email, passwordHash: await bcrypt.hash('Test1234!x', 10), role: 'MANAGER' } });
    const login = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test1234!x' }) });
    const otherToken = ((await login.json()) as any).data.accessToken;
    expect((await call('PATCH', `/site/courses/${courseId}`, otherToken, { showOnSite: false })).status).toBe(404);
    expect((await call('PATCH', `/site/mentors/${m.json.data.id}`, otherToken, { fullName: 'X' })).status).toBe(404);
    expect((await call('DELETE', `/site/testimonials/${tm.json.data.id}`, otherToken)).status).toBe(404);
  });
});
