import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId, parseDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, BadRequestError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { notifyPaymentReceived } from '../../lib/notifications';
import { sendCsv } from '../../lib/csv';
import { branchCondition, branchScopeOf } from '../../lib/branch';
import { PaymentMethod } from '@edu-crm/shared';
import { recordPayment } from './payment.service';

export const paymentsRouter = Router();
paymentsRouter.use(requirePermission('payments.read'));

const paymentCreateSchema = z.object({
  studentId: z.string().cuid(),
  enrollmentId: z.string().cuid(),
  amount: z.coerce.number().positive('Amount must be positive').max(1_000_000_000),
  method: z.nativeEnum(PaymentMethod).default(PaymentMethod.CASH),
  transactionId: z.string().trim().max(100).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
  paidAt: z.string().datetime().optional(),
});

const paymentUpdateSchema = z.object({
  amount: z.coerce.number().positive().max(1_000_000_000).optional(),
  method: z.nativeEnum(PaymentMethod).optional(),
  transactionId: z.string().trim().max(100).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  paidAt: z.string().datetime().optional(),
});

function buildWhere(query: Record<string, unknown>, organizationId: string | undefined, req?: import('express').Request) {
  const where: Record<string, unknown> = { organizationId, deletedAt: null };
  if (typeof query.studentId === 'string' && query.studentId) where.studentId = query.studentId;
  if (typeof query.enrollmentId === 'string' && query.enrollmentId) where.enrollmentId = query.enrollmentId;
  if (typeof query.method === 'string' && query.method) where.method = query.method;
  if (query.from || query.to) {
    where.paidAt = {
      ...(query.from ? { gte: parseDate(query.from) } : {}),
      ...(query.to ? { lte: parseDate(query.to) } : {}),
    };
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    where.student = { OR: [{ fullName: { contains: query.q.trim(), mode: 'insensitive' } }, { phone: { contains: query.q.trim() } }] };
  }
  const scope = req ? branchScopeOf(req) : undefined;
  if (scope) where.student = { ...((where.student as object) ?? {}), AND: [branchCondition(scope)] };
  return where;
}

const paymentInclude = {
  student: { select: { id: true, fullName: true, phone: true } },
  enrollment: { include: { course: { select: { id: true, name: true } }, group: { select: { id: true, name: true } } } },
  createdBy: { select: { id: true, fullName: true } },
};

paymentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = buildWhere(req.query, orgId, req);
    const [total, payments, sum] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findMany({ where, include: paymentInclude, orderBy: { paidAt: 'desc' }, skip, take }),
      prisma.payment.aggregate({ where, _sum: { amount: true } }),
    ]);
    ok(
      res,
      payments.map((p) => ({ ...p, amount: Number(p.amount) })),
      { meta: { ...toMeta(total, page, limit), totalAmount: Number(sum._sum.amount ?? 0) } as never }
    );
  })
);

paymentsRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const payments = await prisma.payment.findMany({
      where: buildWhere(req.query, orgId, req),
      include: { student: { select: { fullName: true } }, enrollment: { include: { course: { select: { name: true } } } } },
      orderBy: { paidAt: 'desc' },
      take: 5000,
    });
    sendCsv(res, 'payments', ['Date', 'Student', 'Course', 'Amount', 'Method', 'Transaction ID', 'Note'], payments.map((p) => [
      p.paidAt.toISOString(), p.student.fullName, p.enrollment.course?.name, Number(p.amount), p.method, p.transactionId, p.note,
    ]));
  })
);

paymentsRouter.post(
  '/',
  requirePermission('payments.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const input = paymentCreateSchema.parse(req.body);

    const { payment, studentName, organizationId } = await recordPayment({
      organizationId: orgId,
      studentId: input.studentId,
      enrollmentId: input.enrollmentId,
      amount: input.amount,
      method: input.method,
      transactionId: input.transactionId,
      note: input.note,
      paidAt: input.paidAt ? parseDate(input.paidAt) : undefined,
      createdById: ctx.id,
    });

    await logActivity(
      ctx,
      { action: 'payment.created', entityType: 'Payment', entityId: payment.id, meta: { studentId: input.studentId, amount: input.amount } },
      req.ip ?? undefined
    );
    await notifyPaymentReceived(organizationId, studentName, input.amount, payment.id);
    created(res, { ...payment, amount: Number(payment.amount) }, 'Payment recorded');
  })
);

async function recomputePaidAmount(tx: { payment: typeof prisma.payment; enrollment: typeof prisma.enrollment }, enrollmentId: string) {
  const sum = await tx.payment.aggregate({
    where: { enrollmentId, deletedAt: null },
    _sum: { amount: true },
  });
  await tx.enrollment.update({
    where: { id: enrollmentId },
    data: { paidAmount: Number(sum._sum.amount ?? 0) },
  });
}

paymentsRouter.patch(
  '/:id',
  requirePermission('payments.edit'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await prisma.payment.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Payment not found');
    const input = paymentUpdateSchema.parse(req.body);

    const payment = await prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id: existing.id },
        data: {
          amount: input.amount,
          method: input.method,
          transactionId: input.transactionId === undefined ? undefined : input.transactionId || null,
          note: input.note === undefined ? undefined : input.note || null,
          paidAt: input.paidAt ? parseDate(input.paidAt) : undefined,
        },
      });
      await recomputePaidAmount(tx as never, existing.enrollmentId);
      return updated;
    });
    await logActivity(
      ctx,
      {
        action: 'payment.updated',
        entityType: 'Payment',
        entityId: payment.id,
        meta: { amountBefore: Number(existing.amount), amountAfter: Number(payment.amount), studentId: existing.studentId },
      },
      req.ip ?? undefined
    );
    ok(res, { ...payment, amount: Number(payment.amount) }, { message: 'Payment updated' });
  })
);

paymentsRouter.delete(
  '/:id',
  requirePermission('payments.delete'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await prisma.payment.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Payment not found');
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
      await recomputePaidAmount(tx as never, existing.enrollmentId);
    });
    await logActivity(
      ctx,
      { action: 'payment.deleted', entityType: 'Payment', entityId: existing.id, meta: { amount: Number(existing.amount), studentId: existing.studentId } },
      req.ip ?? undefined
    );
    ok(res, { deleted: true }, { message: 'Payment deleted' });
  })
);
