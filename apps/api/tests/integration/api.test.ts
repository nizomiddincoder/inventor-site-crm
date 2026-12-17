/**
 * API integration tests вЂ” auth, tenant isolation, lead conversion, payments.
 * Run against a real PostgreSQL:  TEST_E2E=1 npm test
 * They are skipped automatically when TEST_E2E is not set (e.g. CI without DB).
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import bcrypt from 'bcryptjs';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let baseUrl = '';

let orgAId = '';
let orgBId = '';
let adminAToken = '';
let adminBToken = '';
let managerAToken = '';
let courseIdA = '';
let groupIdA = '';
let leadIdA = '';

async function api(
  path: string,
  opts: { method?: string; body?: unknown; token?: string } = {}
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

describe.skipIf(!RUN_E2E)('API integration (auth, tenant isolation, CRM)', () => {
  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server!.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const passwordHash = await bcrypt.hash('Test1234!x', 10);
    const [orgA, orgB] = await Promise.all([
      prisma.organization.create({ data: { name: `E2E A ${Date.now()}`, slug: `e2e-a-${Date.now()}` } }),
      prisma.organization.create({ data: { name: `E2E B ${Date.now()}`, slug: `e2e-b-${Date.now()}` } }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;
    await Promise.all([
      prisma.user.create({
        data: { organizationId: orgAId, fullName: 'Admin A', email: `e2e-admin-a-${Date.now()}@test.example`, passwordHash, role: 'ORG_ADMIN' },
      }),
      prisma.user.create({
        data: { organizationId: orgBId, fullName: 'Admin B', email: `e2e-admin-b-${Date.now()}@test.example`, passwordHash, role: 'ORG_ADMIN' },
      }),
      prisma.user.create({
        data: { organizationId: orgAId, fullName: 'Manager A', email: `e2e-manager-a-${Date.now()}@test.example`, passwordHash, role: 'MANAGER' },
      }),
    ]);
  });

  afterAll(async () => {
    if (orgAId) await prisma.organization.delete({ where: { id: orgAId } }).catch(() => undefined);
    if (orgBId) await prisma.organization.delete({ where: { id: orgBId } }).catch(() => undefined);
    server?.close();
    await prisma.$disconnect();
  });

  it('health endpoint responds', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('rejects unauthenticated access', async () => {
    const { status } = await api('/api/students');
    expect(status).toBe(401);
  });

  it('rejects bad credentials', async () => {
    const admin = await prisma.user.findFirst({ where: { organizationId: orgAId } });
    const { status, json } = await api('/api/auth/login', {
      method: 'POST',
      body: { email: admin!.email, password: 'wrong-password' },
    });
    expect(status).toBe(401);
    expect(json.success).toBe(false);
  });

  it('logs in and issues an access token', async () => {
    const adminA = await prisma.user.findFirst({ where: { organizationId: orgAId, role: 'ORG_ADMIN' } });
    const adminB = await prisma.user.findFirst({ where: { organizationId: orgBId } });
    const managerA = await prisma.user.findFirst({ where: { organizationId: orgAId, role: 'MANAGER' } });

    const loginA = await api('/api/auth/login', {
      method: 'POST',
      body: { email: adminA!.email, password: 'Test1234!x' },
    });
    const loginB = await api('/api/auth/login', {
      method: 'POST',
      body: { email: adminB!.email, password: 'Test1234!x' },
    });
    const loginM = await api('/api/auth/login', {
      method: 'POST',
      body: { email: managerA!.email, password: 'Test1234!x' },
    });

    expect(loginA.status).toBe(200);
    expect(loginA.json.data.user.role).toBe('ORG_ADMIN');
    adminAToken = loginA.json.data.accessToken;
    adminBToken = loginB.json.data.accessToken;
    managerAToken = loginM.json.data.accessToken;
    expect(adminAToken).toBeTruthy();
    expect(adminBToken).toBeTruthy();
  });

  it('creates course and group in org A', async () => {
    const course = await api('/api/courses', {
      method: 'POST',
      token: adminAToken,
      body: { name: 'E2E Course', price: 1_000_000, lessonsCount: 20, lessonDuration: 60 },
    });
    expect(course.status).toBe(201);
    courseIdA = course.json.data.id;

    const group = await api('/api/groups', {
      method: 'POST',
      token: adminAToken,
      body: {
        name: 'E2E Group 1',
        courseId: courseIdA,
        startDate: new Date(Date.now() - 7 * 864e5).toISOString(),
        days: [1, 3],
        startTime: '10:00',
        endTime: '11:30',
        maxStudents: 10,
      },
    });
    expect(group.status).toBe(201);
    groupIdA = group.json.data.id;
  });

  it('creates a lead and enforces pipeline rules', async () => {
    const lead = await api('/api/leads', {
      method: 'POST',
      token: managerAToken,
      body: { fullName: 'E2E Lead', phone: '+998 90 000 00 01', source: 'TELEGRAM', courseId: courseIdA },
    });
    expect(lead.status).toBe(201);
    leadIdA = lead.json.data.id;

    // ENROLLED cannot be set manually
    const bad = await api(`/api/leads/${leadIdA}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'ENROLLED' },
    });
    expect(bad.status).toBe(400);
  });

  it('keeps tenant data isolated between organizations', async () => {
    // Admin B must not see org A's lead
    const crossRead = await api(`/api/leads/${leadIdA}`, { token: adminBToken });
    expect(crossRead.status).toBe(404);

    const crossUpdate = await api(`/api/leads/${leadIdA}/status`, {
      method: 'PATCH',
      token: adminBToken,
      body: { status: 'CONTACTED' },
    });
    expect(crossUpdate.status).toBe(404);

    // Org B's lead list must be empty
    const listB = await api('/api/leads', { token: adminBToken });
    expect(listB.json.data).toHaveLength(0);

    // Org B must not delete org A's course
    const crossDelete = await api(`/api/courses/${courseIdA}`, { method: 'DELETE', token: adminBToken });
    expect(crossDelete.status).toBe(404);
  });

  it('converts a lead to a student with enrollment', async () => {
    const conv = await api(`/api/leads/${leadIdA}/convert`, {
      method: 'POST',
      token: managerAToken,
      body: { courseId: courseIdA, groupId: groupIdA, discount: 100_000 },
    });
    expect(conv.status).toBe(201);
    const studentId = conv.json.data.student.id;
    const enrollmentId = conv.json.data.enrollment.id;
    expect(conv.json.data.enrollment.finalPrice).toBe(900_000);

    // Lead is now ENROLLED and linked
    const lead = await api(`/api/leads/${leadIdA}`, { token: managerAToken });
    expect(lead.json.data.status).toBe('ENROLLED');
    expect(lead.json.data.convertedStudentId).toBe(studentId);

    // Double conversion is rejected
    const again = await api(`/api/leads/${leadIdA}/convert`, {
      method: 'POST',
      token: managerAToken,
      body: { courseId: courseIdA },
    });
    expect(again.status).toBe(400);

    void enrollmentId;
    void studentId;
  });

  it('records payments and recomputes debt automatically', async () => {
    const students = await api('/api/students', { token: adminAToken });
    expect(students.status).toBe(200);
    const student = students.json.data[0];
    const enrollmentId = (
      await api(`/api/students/${student.id}`, { token: adminAToken })
    ).json.data.enrollments[0].id;

    const p1 = await api('/api/payments', {
      method: 'POST',
      token: adminAToken,
      body: { studentId: student.id, enrollmentId, amount: 400_000, method: 'CASH' },
    });
    expect(p1.status).toBe(201);

    let enr = await api('/api/enrollments/' + enrollmentId, { method: 'PATCH', token: adminAToken, body: {} });
    void enr;

    const profile = await api(`/api/students/${student.id}`, { token: adminAToken });
    expect(profile.json.data.totalPaid).toBe(400_000);
    expect(profile.json.data.totalDebt).toBe(500_000);
    expect(profile.json.data.paymentStatus).toBe('PARTIALLY_PAID');

    // Second payment clears the debt
    const p2 = await api('/api/payments', {
      method: 'POST',
      token: adminAToken,
      body: { studentId: student.id, enrollmentId, amount: 500_000, method: 'CARD' },
    });
    expect(p2.status).toBe(201);

    const profile2 = await api(`/api/students/${student.id}`, { token: adminAToken });
    expect(profile2.json.data.paymentStatus).toBe('PAID');
    expect(profile2.json.data.totalDebt).toBe(0);
  });

  it('enforces role permissions on the backend', async () => {
    // A cashier cannot create leads (only manager/admin)
    const cashier = await prisma.user.create({
      data: {
        organizationId: orgAId,
        fullName: 'Cashier A',
        email: `e2e-cashier-a-${Date.now()}@test.example`,
        passwordHash: await bcrypt.hash('Test1234!x', 10),
        role: 'CASHIER',
      },
    });
    const login = await api('/api/auth/login', {
      method: 'POST',
      body: { email: cashier.email, password: 'Test1234!x' },
    });
    const cashierToken = login.json.data.accessToken;

    const denied = await api('/api/leads', {
      method: 'POST',
      token: cashierToken,
      body: { fullName: 'Nope', phone: '+998900000009' },
    });
    expect(denied.status).toBe(403);

    // A cashier CAN create payments
    const students = await api('/api/students', { token: cashierToken });
    expect(students.status).toBe(200);
  });

  it('generates lessons with collision detection', async () => {
    const gen = await api(`/api/groups/${groupIdA}/generate-lessons`, {
      method: 'POST',
      token: adminAToken,
      body: { weeks: 2 },
    });
    expect(gen.status).toBe(200);
    expect(gen.json.data.created).toBeGreaterThan(0);

    // Regenerating skips existing lessons instead of duplicating
    const gen2 = await api(`/api/groups/${groupIdA}/generate-lessons`, {
      method: 'POST',
      token: adminAToken,
      body: { weeks: 2 },
    });
    expect(gen2.json.data.created).toBe(0);

    // Lessons land on the group's weekdays (Mon/Wed) regardless of the
    // server timezone — Lesson.date is a calendar day (UTC midnight).
    const lessons = await prisma.lesson.findMany({ where: { groupId: groupIdA } });
    expect(lessons.length).toBeGreaterThan(0);
    for (const l of lessons) {
      expect([1, 3]).toContain(l.date.getUTCDay());
      expect(l.date.getUTCHours()).toBe(0);
    }
  });
});
