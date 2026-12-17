import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler } from '../../lib/response';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { blockReasonFor } from '../../lib/org-access';
import { getOrgPlan, planUsage } from '../../lib/plan';
import {
  PAYABLE_MONTHS,
  PAYMENT_DETAILS_KEY,
  paymentDto,
  priceFor,
  receiptUpload,
  saveReceipt,
  sendReceipt,
  type PaymentDetails,
} from '../../lib/subscription';
import { publicTariff } from '../auth/auth.routes';

/**
 * /api/billing — the centre's own subscription (ORG_ADMIN, `billing.manage`).
 * Reachable even when the centre is blocked (expired demo / subscription), so
 * the owner can always pay. Payments are confirmed by the platform owner.
 */
export const billingRouter = Router();

function orgIdOf(req: import('express').Request): string {
  const id = req.user?.organizationId;
  if (!id) throw new BadRequestError('Billing is for a centre account');
  return id;
}

const DAY = 24 * 60 * 60 * 1000;

// GET /api/billing
billingRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = orgIdOf(req);
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      include: { tariff: true },
    });
    if (!org) throw new NotFoundError('Organization not found');
    const [tariffs, payments, usage, plan, details] = await Promise.all([
      prisma.tariff.findMany({ where: { isActive: true }, orderBy: [{ position: 'asc' }, { priceMonthly: 'asc' }] }),
      prisma.subscriptionPayment.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      planUsage(orgId),
      getOrgPlan(orgId),
      prisma.platformSetting.findUnique({ where: { key: PAYMENT_DETAILS_KEY } }),
    ]);
    const endsAt = org.planStatus === 'TRIAL' ? org.trialEndsAt : org.planStatus === 'ACTIVE' ? org.subscriptionEndsAt : null;
    const now = Date.now();
    ok(res, {
      organization: { id: org.id, name: org.name, createdAt: org.createdAt },
      status: org.planStatus,
      tariff: org.tariff ? publicTariff(org.tariff) : null,
      trialEndsAt: org.trialEndsAt,
      subscriptionEndsAt: org.subscriptionEndsAt,
      endsAt,
      /** ACTIVE with no end date = lifetime / unlimited. */
      lifetime: org.planStatus === 'ACTIVE' && !org.subscriptionEndsAt,
      daysLeft: endsAt ? Math.max(0, Math.ceil((endsAt.getTime() - now) / DAY)) : null,
      accessBlocked: blockReasonFor(org),
      usage,
      limits: plan.limits,
      features: plan.features,
      tariffs: tariffs.map(publicTariff),
      payableMonths: PAYABLE_MONTHS,
      paymentDetails: (details?.value ?? {}) as PaymentDetails,
      payments: payments.map((p) => paymentDto(p)),
    });
  })
);

const paySchema = z.object({
  tariffId: z.string().min(1).max(64),
  months: z.coerce.number().int().refine((m) => (PAYABLE_MONTHS as readonly number[]).includes(m), 'Invalid period'),
  method: z.enum(['CARD', 'TRANSFER', 'CASH', 'OTHER']).default('CARD'),
  payerName: z.string().trim().max(120).optional().nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
});

// POST /api/billing/payments (JSON or multipart with `file` = receipt) — "I paid": waits for the platform owner.
billingRouter.post(
  '/payments',
  receiptUpload.single('file'),
  asyncHandler(async (req, res) => {
    const orgId = orgIdOf(req);
    const input = paySchema.parse(req.body);
    const tariff = await prisma.tariff.findFirst({ where: { id: input.tariffId, isActive: true } });
    if (!tariff) throw new NotFoundError('Tariff not found');
    const pending = await prisma.subscriptionPayment.count({ where: { organizationId: orgId, status: 'PENDING' } });
    if (pending > 0) throw new ConflictError('You already have a payment waiting for confirmation');
    const amount = priceFor(tariff, input.months);
    if (amount <= 0) throw new AppError('This tariff has no price set', 400);
    const receipt = req.file ? await saveReceipt(req.file) : null;
    const payment = await prisma.subscriptionPayment.create({
      data: {
        organizationId: orgId,
        tariffId: tariff.id,
        tariffName: tariff.name,
        months: input.months,
        amount,
        method: input.method,
        payerName: input.payerName || null,
        note: input.note || null,
        receiptPath: receipt?.receiptPath ?? null,
        receiptMime: receipt?.receiptMime ?? null,
        createdById: req.user!.id,
      },
    });
    await logActivity(
      req.user!,
      { action: 'billing.payment_submitted', entityType: 'SubscriptionPayment', entityId: payment.id, meta: { tariff: tariff.code, months: input.months, amount } },
      req.ip ?? undefined
    );
    created(res, paymentDto(payment), 'Payment sent for confirmation');
  })
);

// GET /api/billing/payments/:id/receipt
billingRouter.get(
  '/payments/:id/receipt',
  asyncHandler(async (req, res) => {
    const payment = await prisma.subscriptionPayment.findFirst({
      where: { id: req.params.id, organizationId: orgIdOf(req) },
    });
    if (!payment) throw new NotFoundError('Payment not found');
    sendReceipt(res, payment);
  })
);

// DELETE /api/billing/payments/:id — withdraw a request that is still pending.
billingRouter.delete(
  '/payments/:id',
  asyncHandler(async (req, res) => {
    const result = await prisma.subscriptionPayment.deleteMany({
      where: { id: req.params.id, organizationId: orgIdOf(req), status: 'PENDING' },
    });
    if (result.count === 0) throw new NotFoundError('Pending payment not found');
    await logActivity(req.user!, { action: 'billing.payment_cancelled', entityType: 'SubscriptionPayment', entityId: req.params.id }, req.ip ?? undefined);
    ok(res, { deleted: true });
  })
);
