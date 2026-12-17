/**
 * Public website API (GET /api/public/site/*): no login, only the SITE_ORG_SLUG centre,
 * only what is marked for the site, no internal fields. Real DB: TEST_E2E=1.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { env } from '../../src/config/env';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let baseUrl = '';
const stamp = Date.now();
const slug = `e2e-site-${stamp}`;

async function get(path: string): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}/api/public/site${path}`);
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

describe.skipIf(!RUN_E2E)('public website API', () => {
  beforeAll(async () => {
    // the site shows this organization (read on the first request, then cached)
    (env as { SITE_ORG_SLUG?: string }).SITE_ORG_SLUG = slug;
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
    const org = await prisma.organization.create({ data: { name: 'E2E Sayt markazi', slug, phone: '+998 90 000 00 00' } });
    const other = await prisma.organization.create({ data: { name: `E2E other ${stamp}`, slug: `e2e-other-${stamp}` } });
    await prisma.siteSettings.create({ data: { organizationId: org.id, siteName: 'E2E Sayt', tagline: 'Kasb o‘rganing', phones: [] } });

    const fe = await prisma.course.create({
      data: {
        organizationId: org.id, name: 'Frontend', slug: 'frontend', showOnSite: true, price: 900000, showPrice: true,
        description: 'ICHKI IZOH', siteCategory: 'IT', legacyPaths: ['/Front_old.html'],
      },
    });
    await prisma.course.create({ data: { organizationId: org.id, name: 'Python', slug: 'python', showOnSite: true, price: 700000, showPrice: false } });
    await prisma.course.create({ data: { organizationId: org.id, name: 'Yashirin kurs', slug: 'yashirin', showOnSite: false, price: 500000 } });
    await prisma.course.create({ data: { organizationId: other.id, name: 'Begona kurs', slug: 'begona', showOnSite: true, price: 100 } });
    const mod = await prisma.courseModule.create({ data: { organizationId: org.id, courseId: fe.id, name: 'HTML va CSS', position: 0 } });
    await prisma.curriculumTopic.create({ data: { organizationId: org.id, courseId: fe.id, moduleId: mod.id, title: 'Teglar', position: 0 } });
    await prisma.mentorProfile.create({ data: { organizationId: org.id, fullName: 'Aliyev Vali', slug: 'aliyev-vali', showOnSite: true } });
    await prisma.mentorProfile.create({ data: { organizationId: org.id, fullName: 'Yashirin Mentor', slug: 'yashirin-mentor', showOnSite: false } });
    await prisma.post.create({ data: { organizationId: org.id, title: 'Chop etilgan', slug: 'chop-etilgan', body: 'Matn', status: 'PUBLISHED', channels: ['SITE'], publishedAt: new Date() } });
    await prisma.post.create({ data: { organizationId: org.id, title: 'Qoralama', slug: 'qoralama', body: 'Matn', status: 'DRAFT', channels: ['SITE'] } });
    await prisma.post.create({ data: { organizationId: org.id, title: 'Faqat Telegram', slug: 'faqat-telegram', body: 'Matn', status: 'PUBLISHED', channels: ['TELEGRAM'], publishedAt: new Date() } });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  it('bootstrap: centre name, settings and the course menu, no login needed', async () => {
    const { status, json } = await get('/bootstrap');
    expect(status).toBe(200);
    expect(json.data.organization.name).toBe('E2E Sayt markazi');
    expect(json.data.settings.siteName).toBe('E2E Sayt');
    expect(json.data.settings.organizationId).toBeUndefined();
    expect(json.data.courses.map((c: any) => c.slug).sort()).toEqual(['frontend', 'python']);
  });

  it('course list: only courses shown on the site, of this centre, without internal fields', async () => {
    const { json } = await get('/courses');
    const slugs = json.data.map((c: any) => c.slug).sort();
    expect(slugs).toEqual(['frontend', 'python']); // not the hidden one, not the other centre's
    const fe = json.data.find((c: any) => c.slug === 'frontend');
    expect(fe.price).toBe(900000);
    expect(fe.description).toBeUndefined();
    expect(fe.organizationId).toBeUndefined();
    expect(fe.showPrice).toBeUndefined();
    // the centre chose not to show the Python price
    expect(json.data.find((c: any) => c.slug === 'python').price).toBeNull();
  });

  it('course page: program by modules; hidden / unknown / other centre → "hidden", never an error', async () => {
    const fe = await get('/courses/frontend');
    expect(fe.status).toBe(200);
    expect(fe.json.data.modules[0].name).toBe('HTML va CSS');
    expect(fe.json.data.topics[0].title).toBe('Teglar');
    expect(fe.json.data.description).toBeUndefined();
    for (const s of ['yashirin', 'yoq-kurs', 'begona']) {
      const r = await get(`/courses/${s}`);
      expect(r.status).toBe(200);
      expect(r.json.data).toEqual({ hidden: true, slug: s });
    }
  });

  it('mentors: only those shown on the site', async () => {
    const list = await get('/mentors');
    expect(list.json.data.map((m: any) => m.slug)).toEqual(['aliyev-vali']);
    expect((await get('/mentors/aliyev-vali')).status).toBe(200);
    expect((await get('/mentors/yashirin-mentor')).status).toBe(404);
  });

  it('news: only published posts meant for the site', async () => {
    const list = await get('/posts');
    expect(list.json.data.items.map((p: any) => p.slug)).toEqual(['chop-etilgan']);
    expect((await get('/posts/chop-etilgan')).status).toBe(200);
    expect((await get('/posts/qoralama')).status).toBe(404);
    expect((await get('/posts/faqat-telegram')).status).toBe(404);
  });

  it('old *.html addresses resolve to the course page (case-insensitive)', async () => {
    expect((await get('/redirect?path=%2FFront_old.html')).json.data.to).toBe('/kurslar/frontend');
    expect((await get('/redirect?path=%2Ffront_OLD.html')).json.data.to).toBe('/kurslar/frontend');
    expect((await get('/redirect?path=%2Fnimadir.html')).json.data.to).toBeNull();
  });

  it('sitemap lists only public pages', async () => {
    const { json } = await get('/sitemap');
    expect(json.data.courses.map((c: any) => c.slug).sort()).toEqual(['frontend', 'python']);
    expect(json.data.mentors.map((m: any) => m.slug)).toEqual(['aliyev-vali']);
    expect(json.data.posts.map((p: any) => p.slug)).toEqual(['chop-etilgan']);
  });
});
