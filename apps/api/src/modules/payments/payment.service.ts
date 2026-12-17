import type { Payment, PaymentMethod, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError, NotFoundError } from '../../lib/errors';

/**
 * The ONE place a real Payment is written. Used by:
 *  - POST /api/payments            (staff records a payment by hand)
 *  - POST /api/payment-requests/:id/confirm (admin confirms a student's claim)
 *  - providers/apply.ts            (future Payme / Click webhooks)
 * It creates the Payment and increments Enrollment.paidAmount in the same
 * transaction, so debts/revenue/reports stay consistent everywhere.
 */
export interface RecordPaymentInput {
  organizationId: string | undefined; // undefined = super admin (any org)
  studentId: string;
  enrollmentId: string;
  amount: number;
  method: PaymentMethod;
  transactionId?: string | null;
  note?: string | null;
  paidAt?: Date;
  createdById?: string | null;
}

type Tx = Prisma.TransactionClient;

export async function loadPayableEnrollment(tx: Tx, input: Pick<RecordPaymentInput, 'organizationId' | 'studentId' | 'enrollmentId'>) {
  const enrollment = await tx.enrollment.findFirst({
    where: { id: input.enrollmentId, organizationId: input.organizationId },
    include: { student: { select: { id: true, fullName: true } }, course: { select: { name: true } } },
  });
  if (!enrollment) throw new NotFoundError('Enrollment not found');
  if (enrollment.studentId !== input.studentId) throw new BadRequestError('Enrollment does not belong to this student');
  if (enrollment.status === 'CANCELLED') throw new BadRequestError('Cannot accept payment for a cancelled enrollment');
  return enrollment;
}

/** Must be called inside a transaction (pass `tx`). */
export async function recordPaymentTx(tx: Tx, input: RecordPaymentInput): Promise<{ payment: Payment; studentName: string; organizationId: string }> {
  if (!(input.amount > 0)) throw new BadRequestError('Amount must be positive');
  const enrollment = await loadPayableEnrollment(tx, input);
  // paying during the trial means they stay: the price applies from now on
  if (enrollment.trial) {
    await tx.enrollment.update({ where: { id: enrollment.id }, data: { trial: false, finalPrice: Number(enrollment.price) - Number(enrollment.discount) } });
    await tx.lead.updateMany({ where: { convertedStudentId: enrollment.studentId, status: 'TRIAL' }, data: { status: 'ENROLLED' } });
  }
  const payment = await tx.payment.create({
    data: {
      organizationId: enrollment.organizationId,
      studentId: enrollment.studentId,
      enrollmentId: enrollment.id,
      amount: input.amount,
      method: input.method,
      transactionId: input.transactionId || null,
      note: input.note || null,
      paidAt: input.paidAt ?? new Date(),
      createdById: input.createdById ?? null,
    },
  });
  await tx.enrollment.update({
    where: { id: enrollment.id },
    data: { paidAmount: { increment: input.amount } },
  });
  return { payment, studentName: enrollment.student.fullName, organizationId: enrollment.organizationId };
}

export async function recordPayment(input: RecordPaymentInput) {
  return prisma.$transaction((tx) => recordPaymentTx(tx, input));
}
