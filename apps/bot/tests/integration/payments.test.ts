/**
 * Payment reminders, weekly debtors report and student payment claims
 * against a real PostgreSQL.  Run: TEST_E2E=1 npm test -w @edu-crm/bot  (throwaway DB only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { addCalendarDays, calendarDay, zonedInstant } from '@edu-crm/shared';
import { prisma } from '../../src/db';
import { runPaymentReminders, type SendWithButton } from '../../src/payments/reminders';
import { runWeeklyDebtorsReport } from '../../src/payments/debtors-report';
import { createPaymentClaim, studentDebts } from '../../src/payments/claim';
import { RateLimiter } from '../../src/broadcast/rate-limit';

const RUN_E2E = process.env.TEST_E2E === '1';
const TZ = 'Asia/Tashkent';
const org = { id: '', timezone: TZ, currency: 'UZS' };
const today = calendarDay(TZ);
const at = (hhmm: string, offsetDays = 0) => zonedInstant(addCalendarDays(today, offsetDays), hhmm, TZ);
const enr: Record<string, string> = {};
const students: Record<string, string> = {};

describe.skipIf(!RUN_E2E)('payments in the bot', () => {
  beforeAll(async () => {
    const o = await prisma.organization.create({ data: { name: 'E2E PAY', slug: `e2e-pay-${Date.now()}`, timezone: TZ } });
    org.id = o.id;
    const course = await prisma.course.create({ data: { organizationId: o.id, name: 'IELTS', price: 1_000_000 } });
    // dueOffset: days from today to the due date (Enrollment.endDate)
    const cases: Record<string, { dueOffset: number; paid?: number; status?: 'ACTIVE' | 'CANCELLED'; linked?: boolean }> = {
      soon: { dueOffset: 3 },
      dueToday: { dueOffset: 0 },
      late4: { dueOffset: -4 },
      late7: { dueOffset: -7 },
      late13: { dueOffset: -13 },
      paidUp: { dueOffset: 0, paid: 1_000_000 },
      cancelled: { dueOffset: 0, status: 'CANCELLED' },
      notLinked: { dueOffset: 0, linked: false },
    };
    let tg = 7100;
    for (const [name, c] of Object.entries(cases)) {
      const s = await prisma.student.create({ data: { organizationId: o.id, fullName: name, phone: `+9989${tg}0000` } });
      students[name] = s.id;
      const e = await prisma.enrollment.create({
        data: {
          organizationId: o.id, studentId: s.id, courseId: course.id, startDate: new Date(), price: 1_000_000,
          finalPrice: 1_000_000, paidAmount: c.paid ?? 0, status: c.status ?? 'ACTIVE', endDate: addCalendarDays(today, c.dueOffset),
        },
      });
      enr[name] = e.id;
      if (c.linked !== false) {
        await prisma.telegramAccount.create({
          data: { organizationId: o.id, telegramUserId: BigInt(tg), chatId: BigInt(tg), phone: `+${tg}`, role: 'STUDENT', studentId: s.id },
        });
      }
      tg++;
    }
    const admin = await prisma.user.create({
      data: { organizationId: o.id, fullName: 'Admin', email: `e2e-pay-${Date.now()}@test.example`, passwordHash: 'x', role: 'ORG_ADMIN' },
    });
    await prisma.telegramAccount.create({
      data: { organizationId: o.id, telegramUserId: 7999n, chatId: 7999n, phone: '+7999', role: 'ADMIN', userId: admin.id },
    });
  });

  afterAll(async () => {
    if (org.id) {
      const where = { organizationId: org.id };
      await prisma.paymentReminder.deleteMany({ where });
      await prisma.paymentRequest.deleteMany({ where });
      await prisma.notification.deleteMany({ where });
      await prisma.telegramAccount.deleteMany({ where });
      await prisma.enrollment.deleteMany({ where });
      await prisma.student.deleteMany({ where });
      await prisma.course.deleteMany({ where });
      await prisma.user.deleteMany({ where });
      await prisma.jobRun.deleteMany({ where: { key: { contains: org.id } } });
      await prisma.organization.delete({ where: { id: org.id } });
    }
    await prisma.$disconnect();
  });

  it('sends the right reminder kind once, only after the reminder time, only to linked debtors', async () => {
    const sent: { chatId: string; html: string; button?: string }[] = [];
    const send: SendWithButton = async (chatId, html, kb) => {
      sent.push({ chatId, html, button: (kb?.inline_keyboard[0]?.[0] as { callback_data?: string } | undefined)?.callback_data });
      return true;
    };
    const deps = { send, limiter: new RateLimiter(1000) };

    const early = await runPaymentReminders(org, deps, { time: '10:00', now: at('09:30') });
    expect(early.checked).toBe(0); // before 10:00 nothing happens

    const r = await runPaymentReminders(org, deps, { time: '10:00', now: at('10:05') });
    expect(r.sent).toEqual({ BEFORE_3D: 1, DUE_DAY: 1, OVERDUE_1: 1, OVERDUE_2: 1 });
    expect(r.noTelegram).toBe(1);
    const kinds = Object.fromEntries(
      (await prisma.paymentReminder.findMany({ where: { organizationId: org.id } })).map((x) => [x.enrollmentId, x.kind])
    );
    expect(kinds).toEqual({
      [enr.soon!]: 'BEFORE_3D',
      [enr.dueToday!]: 'DUE_DAY',
      [enr.late4!]: 'OVERDUE_1',
      [enr.late7!]: 'OVERDUE_2',
    });
    expect(sent.find((s) => s.html.includes("Bugun to'lov kuni"))?.button).toBe(`pay:e:${enr.dueToday}`);
    expect(sent.some((s) => s.html.includes('7 kun o\'tdi'))).toBe(true);

    sent.length = 0;
    await runPaymentReminders(org, deps, { time: '10:00', now: at('15:00') });
    expect(sent).toHaveLength(0); // same day, already sent

    // A new due date starts a fresh cycle
    await prisma.enrollment.update({ where: { id: enr.late13! }, data: { endDate: addCalendarDays(today, 2) } });
    const r2 = await runPaymentReminders(org, deps, { time: '10:00', now: at('15:01') });
    expect(r2.sent).toEqual({ BEFORE_3D: 1 });
  });

  it('weekly debtors report: on the configured weekday, once per week, with CSV', async () => {
    const weekday = today.getUTCDay();
    const html: string[] = [];
    const docs: { name: string; size: number }[] = [];
    const deps = {
      sendHtml: async (_c: string, h: string) => (html.push(h), true),
      sendDocument: async (_c: string, f: Buffer, name: string) => (docs.push({ name, size: f.length }), true),
    };
    expect(await runWeeklyDebtorsReport(org, deps, { weekday: (weekday + 1) % 7, time: '09:00', now: at('10:00') })).toEqual({ sent: false });
    expect(await runWeeklyDebtorsReport(org, deps, { weekday, time: '09:00', now: at('08:00') })).toEqual({ sent: false });

    const r = await runWeeklyDebtorsReport(org, deps, { weekday, time: '09:00', now: at('09:30') });
    expect(r).toEqual({ sent: true, debtors: 6 }); // all ACTIVE with debt (incl. not linked), not paidUp/cancelled
    expect(html[0]).toContain('Haftalik qarzdorlar hisoboti');
    expect(docs).toHaveLength(1);
    expect(await runWeeklyDebtorsReport(org, deps, { weekday, time: '09:00', now: at('12:00') })).toEqual({ sent: false });
  });

  it('student payment claim: validated, one pending at a time, staff notified', async () => {
    const debts = await studentDebts(org.id, students.dueToday!);
    expect(debts).toHaveLength(1);
    expect(debts[0]!.debt).toBe(1_000_000);

    const base = { organizationId: org.id, studentId: students.dueToday!, enrollmentId: enr.dueToday!, receiptFileId: 'PHOTO', receiptFileType: 'photo' as const };
    expect(await createPaymentClaim({ ...base, amount: 2_000_000 })).toEqual({ ok: false, reason: 'too_large' });
    // someone else's enrollment
    expect(await createPaymentClaim({ ...base, enrollmentId: enr.soon!, amount: 100_000 })).toMatchObject({ ok: false, reason: 'not_found' });
    const ok = await createPaymentClaim({ ...base, amount: 400_000 });
    expect(ok).toMatchObject({ ok: true, amount: 400_000, courseName: 'IELTS' });
    expect(await createPaymentClaim({ ...base, amount: 100_000 })).toEqual({ ok: false, reason: 'pending_exists' });

    const req = await prisma.paymentRequest.findFirstOrThrow({ where: { enrollmentId: enr.dueToday! } });
    expect(req).toMatchObject({ status: 'PENDING', source: 'STUDENT_BOT', provider: 'manual', receiptFileId: 'PHOTO' });
    // Debt is unchanged until a staff member confirms in the CRM
    expect(Number((await prisma.enrollment.findUniqueOrThrow({ where: { id: enr.dueToday! } })).paidAmount)).toBe(0);
    expect(await prisma.notification.count({ where: { organizationId: org.id, entityType: 'PaymentRequest' } })).toBe(1);
  });
});
