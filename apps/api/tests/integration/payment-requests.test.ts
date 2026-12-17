/**
 * Manual confirmation of payment requests + the provider hook (future Payme/Click).
 * Run: TEST_E2E=1 npm test   (throwaway database only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { signAccessToken } from '../../src/lib/jwt';
import { applyProviderPayment } from '../../src/modules/payments/providers/apply';

const RUN_E2E = process.env.TEST_E2E === '1';

let server: Server | null = null;
let baseUrl = '';
const ids = { org: '', student: '', enrollment: '', req1: '', req2: '' };
const tokens = { cashier: '', teacher: '' };

async function call(method: string, path: string, token: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

const paid = async () => Number((await prisma.enrollment.findUniqueOrThrow({ where: { id: ids.enrollment } })).paidAmount);

describe.skipIf(!RUN_E2E)('payment requests & providers', () => {
  beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: 'E2E PR', slug: `e2e-pr-${Date.now()}` } });
    ids.org = org.id;
    const mk = (role: 'CASHIER' | 'TEACHER') =>
      prisma.user.create({ data: { organizationId: org.id, fullName: role, email: `e2e-pr-${role}-${Date.now()}@test.example`, passwordHash: 'x', role } });
    const [cashier, teacher] = await Promise.all([mk('CASHIER'), mk('TEACHER')]);
    const tok = (u: { id: string; email: string; role: string }) => signAccessToken({ sub: u.id, email: u.email, role: u.role as never, organizationId: org.id });
    tokens.cashier = tok(cashier);
    tokens.teacher = tok(teacher);

    const course = await prisma.course.create({ data: { organizationId: org.id, name: 'C', price: 1_000_000 } });
    const s = await prisma.student.create({ data: { organizationId: org.id, fullName: 'Ali', phone: '+998901234567' } });
    ids.student = s.id;
    const e = await prisma.enrollment.create({
      data: { organizationId: org.id, studentId: s.id, courseId: course.id, startDate: new Date(), price: 1_000_000, finalPrice: 1_000_000 },
    });
    ids.enrollment = e.id;
    const mkReq = (amount: number) =>
      prisma.paymentRequest.create({ data: { organizationId: org.id, studentId: s.id, enrollmentId: e.id, amount, receiptFileId: 'F' } });
    ids.req1 = (await mkReq(300_000)).id;
    ids.req2 = (await mkReq(200_000)).id;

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
      await prisma.paymentRequest.deleteMany({ where });
      await prisma.payment.deleteMany({ where });
      await prisma.activityLog.deleteMany({ where });
      await prisma.notification.deleteMany({ where });
      await prisma.enrollment.deleteMany({ where });
      await prisma.student.deleteMany({ where });
      await prisma.course.deleteMany({ where });
      await prisma.user.deleteMany({ where });
      await prisma.organization.delete({ where: { id: ids.org } });
    }
    server?.close();
    await prisma.$disconnect();
  });

  it('lists pending requests; teachers have no access', async () => {
    const r = await call('GET', '/api/payment-requests', tokens.cashier);
    expect(r.status).toBe(200);
    expect(r.json.data).toHaveLength(2);
    expect(r.json.meta.pendingCount).toBe(2);
    expect(r.json.data[0]).toMatchObject({ hasReceipt: true, enrollment: { debt: 1_000_000 } });
    expect(r.json.data[0].receiptFileId).toBeUndefined();
    expect((await call('GET', '/api/payment-requests', tokens.teacher)).status).toBe(403);
  });

  it('confirm → real Payment, debt goes down; second confirm → 409', async () => {
    const r = await call('POST', `/api/payment-requests/${ids.req1}/confirm`, tokens.cashier, { amount: 350_000 });
    expect(r.status).toBe(200);
    expect(await paid()).toBe(350_000);
    const reqRow = await prisma.paymentRequest.findUniqueOrThrow({ where: { id: ids.req1 } });
    expect(reqRow).toMatchObject({ status: 'CONFIRMED' });
    expect(reqRow.paymentId).toBe(r.json.data.paymentId);
    expect(Number((await prisma.payment.findUniqueOrThrow({ where: { id: reqRow.paymentId! } })).amount)).toBe(350_000);

    const again = await call('POST', `/api/payment-requests/${ids.req1}/confirm`, tokens.cashier, {});
    expect(again.status).toBe(409);
    expect(await paid()).toBe(350_000);
  });

  it('reject needs a reason and does not touch the debt', async () => {
    expect((await call('POST', `/api/payment-requests/${ids.req2}/reject`, tokens.cashier, {})).status).toBe(422);
    const r = await call('POST', `/api/payment-requests/${ids.req2}/reject`, tokens.cashier, { reason: "Chek o'qilmaydi" });
    expect(r.status).toBe(200);
    expect(await prisma.paymentRequest.findUniqueOrThrow({ where: { id: ids.req2 } })).toMatchObject({ status: 'REJECTED', rejectReason: "Chek o'qilmaydi" });
    expect(await paid()).toBe(350_000);
  });

  it('provider hook is idempotent (same transaction id applied once)', async () => {
    const event = {
      provider: 'payme',
      externalId: 'trx-123',
      organizationId: ids.org,
      enrollmentId: ids.enrollment,
      studentId: ids.student,
      amount: 100_000,
      paidAt: new Date(),
    };
    const results = await Promise.all([applyProviderPayment(event), applyProviderPayment(event), applyProviderPayment(event)]);
    expect(results.filter((r) => r.status === 'applied')).toHaveLength(1);
    expect(new Set(results.map((r) => r.paymentId)).size).toBe(1);
    expect(await paid()).toBe(450_000);
    expect(await prisma.paymentRequest.count({ where: { provider: 'payme', externalId: 'trx-123', status: 'CONFIRMED' } })).toBe(1);
  });
});
