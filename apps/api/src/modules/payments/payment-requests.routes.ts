import { Router } from 'express';
import { z } from 'zod';
import { PaymentMethod } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { orgBotToken, telegramApiRoot } from '../../lib/telegram';
import { ok, asyncHandler, parsePagination, toMeta, resolveOrganizationId, parseDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { AppError, ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { notifyPaymentReceived } from '../../lib/notifications';
import { recordPaymentTx } from './payment.service';
import { notifyStudentPaymentDecision } from './student-notify';

/**
 * Payment requests: payments a student says they made (bot + receipt), or that a
 * provider reported. Staff with payments.write confirm (→ real Payment, debt
 * goes down) or reject them. GET /api/payment-requests?status=PENDING|CONFIRMED|REJECTED
 */
export const paymentRequestsRouter = Router();
paymentRequestsRouter.use(requirePermission('payments.read'));

const include = {
  student: { select: { id: true, fullName: true, phone: true } },
  enrollment: {
    select: {
      id: true, finalPrice: true, paidAmount: true, endDate: true,
      course: { select: { name: true } }, group: { select: { name: true } },
    },
  },
  reviewedBy: { select: { id: true, fullName: true } },
} as const;

paymentRequestsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const status = typeof req.query.status === 'string' && ['PENDING', 'CONFIRMED', 'REJECTED'].includes(req.query.status)
      ? (req.query.status as 'PENDING' | 'CONFIRMED' | 'REJECTED')
      : 'PENDING';
    const where = { organizationId: orgId, status };
    const [total, items, pendingCount] = await Promise.all([
      prisma.paymentRequest.count({ where }),
      prisma.paymentRequest.findMany({ where, include, orderBy: { createdAt: status === 'PENDING' ? 'asc' : 'desc' }, skip, take }),
      prisma.paymentRequest.count({ where: { organizationId: orgId, status: 'PENDING' } }),
    ]);
    ok(
      res,
      items.map((r) => ({
        ...r,
        amount: Number(r.amount),
        hasReceipt: Boolean(r.receiptFileId),
        receiptFileId: undefined,
        enrollment: {
          ...r.enrollment,
          debt: Math.max(0, Number(r.enrollment.finalPrice) - Number(r.enrollment.paidAmount)),
        },
      })),
      { meta: { ...toMeta(total, page, limit), pendingCount } as never }
    );
  })
);

/**
 * GET /:id/receipt — the receipt image/file, proxied from Telegram so staff
 * can see it in the CRM. Works with the cloud Bot API (files ≤ 20 MB).
 */
paymentRequestsRouter.get(
  '/:id/receipt',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const r = await prisma.paymentRequest.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    if (!r?.receiptFileId) throw new NotFoundError('Receipt not found');
    // The receipt was sent to this centre's bot — only that bot's token can fetch it.
    const token = await orgBotToken(r.organizationId);
    if (!token) throw new AppError('No Telegram bot is connected', 503);
    const root = telegramApiRoot();
    const info = (await fetch(`${root}/bot${token}/getFile?file_id=${encodeURIComponent(r.receiptFileId)}`, {
      signal: AbortSignal.timeout(10_000),
    }).then((x) => x.json())) as { ok: boolean; result?: { file_path?: string } };
    const filePath = info.result?.file_path;
    if (!info.ok || !filePath) throw new AppError('Could not fetch the receipt from Telegram', 502);
    if (filePath.startsWith('/')) {
      // Local Bot API Server returns a path on its own disk (LOCAL-BOT-API.md).
      throw new AppError('Receipt preview is not available with the Local Bot API Server', 501);
    }
    const file = await fetch(`${root}/file/bot${token}/${filePath}`, { signal: AbortSignal.timeout(20_000) });
    if (!file.ok) throw new AppError('Could not download the receipt', 502);
    res.setHeader('Content-Type', file.headers.get('content-type') ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(Buffer.from(await file.arrayBuffer()));
  })
);

const confirmSchema = z.object({
  amount: z.coerce.number().positive().max(1_000_000_000).optional(), // admin may correct the amount
  method: z.nativeEnum(PaymentMethod).optional(),
  paidAt: z.string().datetime().optional(),
  note: z.string().trim().max(500).optional().nullable(),
});

paymentRequestsRouter.post(
  '/:id/confirm',
  requirePermission('payments.confirm'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const input = confirmSchema.parse(req.body ?? {});
    const request = await prisma.paymentRequest.findFirst({
      where: { id: req.params.id, organizationId: orgId },
      include: { enrollment: { select: { course: { select: { name: true } } } } },
    });
    if (!request) throw new NotFoundError('Payment request not found');
    if (request.status !== 'PENDING') throw new ConflictError(`Request is already ${request.status.toLowerCase()}`);
    const amount = input.amount ?? Number(request.amount);

    const result = await prisma.$transaction(async (tx) => {
      // Claim first: a double click or two admins can't create two payments.
      const claimed = await tx.paymentRequest.updateMany({
        where: { id: request.id, status: 'PENDING' },
        data: { status: 'CONFIRMED', reviewedById: ctx.id, reviewedAt: new Date(), amount },
      });
      if (claimed.count !== 1) throw new ConflictError('Request was already processed');
      const recorded = await recordPaymentTx(tx, {
        organizationId: request.organizationId,
        studentId: request.studentId,
        enrollmentId: request.enrollmentId,
        amount,
        method: input.method ?? request.method,
        transactionId: `request:${request.id}`,
        note: input.note ?? request.note,
        paidAt: input.paidAt ? parseDate(input.paidAt) : request.createdAt,
        createdById: ctx.id,
      });
      await tx.paymentRequest.update({ where: { id: request.id }, data: { paymentId: recorded.payment.id } });
      return recorded;
    });

    await logActivity(
      ctx,
      { action: 'payment_request.confirmed', entityType: 'Payment', entityId: result.payment.id, meta: { requestId: request.id, amount } },
      req.ip ?? undefined
    );
    await notifyPaymentReceived(result.organizationId, result.studentName, amount, result.payment.id);
    await notifyStudentPaymentDecision(request.studentId, { confirmed: true, amount, courseName: request.enrollment.course.name });
    ok(res, { requestId: request.id, paymentId: result.payment.id, amount }, { message: 'Payment confirmed' });
  })
);

paymentRequestsRouter.post(
  '/:id/reject',
  requirePermission('payments.confirm'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const { reason } = z.object({ reason: z.string().trim().min(2, 'Reason is required').max(300) }).parse(req.body ?? {});
    const request = await prisma.paymentRequest.findFirst({
      where: { id: req.params.id, organizationId: orgId },
      include: { enrollment: { select: { course: { select: { name: true } } } } },
    });
    if (!request) throw new NotFoundError('Payment request not found');
    const res2 = await prisma.paymentRequest.updateMany({
      where: { id: request.id, status: 'PENDING' },
      data: { status: 'REJECTED', rejectReason: reason, reviewedById: ctx.id, reviewedAt: new Date() },
    });
    if (res2.count !== 1) throw new ConflictError(`Request is already ${request.status.toLowerCase()}`);
    await logActivity(ctx, { action: 'payment_request.rejected', entityType: 'PaymentRequest', entityId: request.id, meta: { reason } }, req.ip ?? undefined);
    await notifyStudentPaymentDecision(request.studentId, {
      confirmed: false,
      amount: Number(request.amount),
      reason,
      courseName: request.enrollment.course.name,
    });
    ok(res, { requestId: request.id }, { message: 'Payment request rejected' });
  })
);
