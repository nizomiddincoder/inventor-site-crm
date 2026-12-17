/**
 * GET /api/quizzes (+ /:id) — quiz results on the platform, with teacher scoping.
 * Run: TEST_E2E=1 npm test   (throwaway database only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { signAccessToken } from '../../src/lib/jwt';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let baseUrl = '';
const ids = { org: '', quiz: '', group: '', sA: '', sB: '' };
const tokens = { admin: '', teacher: '', otherTeacher: '', cashier: '' };

async function get(path: string, token: string) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

describe.skipIf(!RUN_E2E)('quiz results API', () => {
  beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: 'E2E QZ', slug: `e2e-qz-${Date.now()}` } });
    ids.org = org.id;
    const user = (role: 'ORG_ADMIN' | 'TEACHER' | 'CASHIER', name: string) =>
      prisma.user.create({ data: { organizationId: org.id, fullName: name, email: `e2e-qz-${name}-${Date.now()}@test.example`, passwordHash: 'x', role } });
    const [admin, tUser, t2User, cashier] = await Promise.all([user('ORG_ADMIN', 'admin'), user('TEACHER', 't1'), user('TEACHER', 't2'), user('CASHIER', 'cash')]);
    const tok = (u: { id: string; email: string; role: string }) =>
      signAccessToken({ sub: u.id, email: u.email, role: u.role as never, organizationId: org.id });
    tokens.admin = tok(admin); tokens.teacher = tok(tUser); tokens.otherTeacher = tok(t2User); tokens.cashier = tok(cashier);

    const [t1] = await Promise.all([
      prisma.teacher.create({ data: { organizationId: org.id, fullName: 'T1', userId: tUser.id } }),
      prisma.teacher.create({ data: { organizationId: org.id, fullName: 'T2', userId: t2User.id } }),
    ]);
    const course = await prisma.course.create({ data: { organizationId: org.id, name: 'C', price: 1 } });
    const group = await prisma.group.create({
      data: { organizationId: org.id, courseId: course.id, name: 'G-1', teacherId: t1.id, startDate: new Date(), days: [1], startTime: '10:00', endTime: '11:00' },
    });
    ids.group = group.id;
    const lesson = await prisma.lesson.create({ data: { organizationId: org.id, groupId: group.id, date: new Date('2026-10-12T00:00:00Z'), startTime: '10:00', endTime: '11:00' } });
    const [a, b] = await Promise.all([
      prisma.student.create({ data: { organizationId: org.id, fullName: 'Ali', phone: '+998900000001' } }),
      prisma.student.create({ data: { organizationId: org.id, fullName: 'Vali', phone: '+998900000002' } }),
    ]);
    ids.sA = a.id; ids.sB = b.id;
    for (const s of [a, b]) {
      await prisma.enrollment.create({ data: { organizationId: org.id, studentId: s.id, courseId: course.id, groupId: group.id, startDate: new Date(), price: 1, finalPrice: 1 } });
    }
    const quiz = await prisma.quiz.create({
      data: {
        organizationId: org.id, lessonId: lesson.id, status: 'PUBLISHED', passPercent: 60, deliveredAt: new Date(), closesAt: new Date(),
        questions: {
          create: [0, 1, 2, 3, 4].map((i) => ({ position: i, text: `Q${i}`, options: ['x', 'y', 'z'], correctIndex: 0 })),
        },
      },
    });
    ids.quiz = quiz.id;
    // Ali: 4/5 = 80% passed; Vali: not taken
    await prisma.quizAttempt.create({
      data: { organizationId: org.id, quizId: quiz.id, studentId: a.id, answers: [0, 0, 0, 0, 1], currentIndex: 5, total: 5, score: 4, percent: 80, passed: true, finishedAt: new Date() },
    });

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (ids.org) {
      const where = { organizationId: ids.org };
      await prisma.quiz.deleteMany({ where });
      await prisma.lesson.deleteMany({ where });
      await prisma.enrollment.deleteMany({ where });
      await prisma.group.deleteMany({ where });
      await prisma.student.deleteMany({ where });
      await prisma.course.deleteMany({ where });
      await prisma.teacher.deleteMany({ where });
      await prisma.user.deleteMany({ where });
      await prisma.organization.delete({ where: { id: ids.org } });
    }
    server?.close();
    await prisma.$disconnect();
  });

  it('admin sees the list with summary stats', async () => {
    const r = await get('/api/quizzes', tokens.admin);
    expect(r.status).toBe(200);
    expect(r.json.data).toHaveLength(1);
    expect(r.json.data[0]).toMatchObject({ questionsCount: 5, students: 2, finished: 1, passed: 1, failed: 0, notTaken: 1, averagePercent: 80 });
  });

  it('detail: per-student status and per-question correct rate', async () => {
    const r = await get(`/api/quizzes/${ids.quiz}`, tokens.admin);
    expect(r.status).toBe(200);
    const byName = Object.fromEntries(r.json.data.results.map((x: any) => [x.student.fullName, x]));
    expect(byName.Ali).toMatchObject({ status: 'PASSED', score: 4, percent: 80 });
    expect(byName.Vali).toMatchObject({ status: 'NOT_TAKEN', percent: null });
    expect(r.json.data.questions.map((q: any) => q.correctRate)).toEqual([100, 100, 100, 100, 0]);
  });

  it('teachers see only their own groups; cashier has no access', async () => {
    expect((await get('/api/quizzes', tokens.teacher)).json.data).toHaveLength(1);
    expect((await get('/api/quizzes', tokens.otherTeacher)).json.data).toHaveLength(0);
    expect((await get(`/api/quizzes/${ids.quiz}`, tokens.otherTeacher)).status).toBe(404);
    expect((await get('/api/quizzes', tokens.cashier)).status).toBe(403);
  });
});
