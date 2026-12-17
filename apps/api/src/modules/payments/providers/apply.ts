import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { logActivity } from '../../../lib/audit';
import { notifyPaymentReceived } from '../../../lib/notifications';
import { recordPaymentTx } from '../payment.service';
import { notifyStudentPaymentDecision } from '../student-notify';
import type { ProviderPaymentEvent } from './types';

/**
 * Entry point for automatic providers (Payme / Click): "money arrived".
 * Idempotent — the same (provider, externalId) is applied once, however many
 * times the provider retries its callback. Writes the PaymentRequest (as
 * CONFIRMED, source PROVIDER) and the real Payment in ONE transaction.
 */
export async function applyProviderPayment(
  event: ProviderPaymentEvent
): Promise<{ status: 'applied' | 'duplicate'; paymentId: string }> {
  const existing = await prisma.paymentRequest.findUnique({
    where: { provider_externalId: { provider: event.provider, externalId: event.externalId } },
  });
  if (existing?.paymentId) return { status: 'duplicate', paymentId: existing.paymentId };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const { payment, studentName, organizationId } = await recordPaymentTx(tx, {
        organizationId: event.organizationId,
        studentId: event.studentId,
        enrollmentId: event.enrollmentId,
        amount: event.amount,
        method: event.method ?? 'CARD',
        transactionId: `${event.provider}:${event.externalId}`,
        paidAt: event.paidAt,
      });
      await tx.paymentRequest.create({
        data: {
          organizationId,
          studentId: event.studentId,
          enrollmentId: event.enrollmentId,
          amount: event.amount,
          method: event.method ?? 'CARD',
          source: 'PROVIDER',
          provider: event.provider,
          externalId: event.externalId,
          status: 'CONFIRMED',
          paymentId: payment.id,
          reviewedAt: new Date(),
        },
      });
      return { payment, studentName, organizationId };
    });
    await logActivity(null, {
      action: 'payment.provider',
      entityType: 'Payment',
      entityId: result.payment.id,
      meta: { provider: event.provider, externalId: event.externalId, amount: event.amount },
    });
    await notifyPaymentReceived(result.organizationId, result.studentName, event.amount, result.payment.id);
    await notifyStudentPaymentDecision(event.studentId, { confirmed: true, amount: event.amount });
    return { status: 'applied', paymentId: result.payment.id };
  } catch (err) {
    // Two callbacks raced: the unique (provider, externalId) rolled one back
    // (Prisma logs that error once; the outcome is still a single payment).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const again = await prisma.paymentRequest.findUnique({
        where: { provider_externalId: { provider: event.provider, externalId: event.externalId } },
      });
      if (again?.paymentId) return { status: 'duplicate', paymentId: again.paymentId };
    }
    throw err;
  }
}
