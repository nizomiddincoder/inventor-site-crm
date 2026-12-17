import { prisma } from '../db';

/**
 * Student says "I paid": a PaymentRequest (PENDING) with the receipt's Telegram
 * file_id. It changes NOTHING in debts until a staff member confirms it in the
 * CRM (apps/api payment-requests.routes.ts → recordPaymentTx).
 */

export const MIN_CLAIM_AMOUNT = 1000;

/** "500 000", "500000 so'm", "1.2 mln" is NOT supported — plain numbers only. */
export function parseAmount(text: string): number | null {
  const digits = text.replace(/so['ʻ‘’`]?m|sum|uzs/gi, '').replace(/[\s.,_]/g, '');
  if (!/^\d{1,12}$/.test(digits)) return null;
  const n = Number(digits);
  return n > 0 ? n : null;
}

/** ACTIVE enrollments of the student that still have a debt. */
export async function studentDebts(organizationId: string, studentId: string) {
  const rows = await prisma.enrollment.findMany({
    where: {
      organizationId,
      studentId,
      status: 'ACTIVE',
      finalPrice: { gt: 0 },
      paidAmount: { lt: prisma.enrollment.fields.finalPrice },
    },
    include: { course: { select: { name: true } }, group: { select: { name: true } } },
    orderBy: { endDate: 'asc' },
  });
  return rows.map((e) => ({
    enrollmentId: e.id,
    courseName: e.course.name,
    groupName: e.group?.name ?? null,
    debt: Number(e.finalPrice) - Number(e.paidAmount),
    endDate: e.endDate,
  }));
}

export type ClaimResult =
  | { ok: true; requestId: string; amount: number; courseName: string; studentName: string }
  | { ok: false; reason: 'not_found' | 'no_debt' | 'too_small' | 'too_large' | 'pending_exists' };

export async function createPaymentClaim(input: {
  organizationId: string;
  studentId: string;
  enrollmentId: string;
  amount: number;
  receiptFileId: string;
  receiptFileType: 'photo' | 'document';
}): Promise<ClaimResult> {
  const e = await prisma.enrollment.findFirst({
    where: { id: input.enrollmentId, organizationId: input.organizationId, studentId: input.studentId, status: 'ACTIVE' },
    include: { course: { select: { name: true } }, student: { select: { fullName: true } } },
  });
  if (!e) return { ok: false, reason: 'not_found' };
  const debt = Number(e.finalPrice) - Number(e.paidAmount);
  if (debt <= 0) return { ok: false, reason: 'no_debt' };
  if (input.amount < Math.min(MIN_CLAIM_AMOUNT, debt)) return { ok: false, reason: 'too_small' };
  if (input.amount > debt) return { ok: false, reason: 'too_large' };
  const pending = await prisma.paymentRequest.count({ where: { enrollmentId: e.id, status: 'PENDING' } });
  if (pending > 0) return { ok: false, reason: 'pending_exists' };

  const request = await prisma.paymentRequest.create({
    data: {
      organizationId: input.organizationId,
      studentId: input.studentId,
      enrollmentId: e.id,
      amount: input.amount,
      method: 'TRANSFER',
      source: 'STUDENT_BOT',
      provider: 'manual',
      receiptFileId: input.receiptFileId,
      receiptFileType: input.receiptFileType,
    },
  });

  // In-app notification for everyone who can confirm payments (payments.write).
  const staff = await prisma.user.findMany({
    where: { organizationId: input.organizationId, status: 'ACTIVE', deletedAt: null, role: { in: ['ORG_ADMIN', 'MANAGER', 'CASHIER', 'OPERATOR'] } },
    select: { id: true },
  });
  if (staff.length) {
    await prisma.notification.createMany({
      data: staff.map((u) => ({
        organizationId: input.organizationId,
        userId: u.id,
        type: 'PAYMENT_RECEIVED' as const,
        title: 'Payment to confirm',
        message: `${e.student.fullName} reported a payment of ${Math.round(input.amount)} for ${e.course.name}`,
        entityType: 'PaymentRequest',
        entityId: request.id,
      })),
    });
  }
  return { ok: true, requestId: request.id, amount: input.amount, courseName: e.course.name, studentName: e.student.fullName };
}
