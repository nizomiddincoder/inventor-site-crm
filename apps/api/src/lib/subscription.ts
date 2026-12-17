import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Response } from 'express';
import multer from 'multer';
import type { Prisma, SubscriptionPayment } from '@prisma/client';
import { tariffPrice } from '@edu-crm/shared';
import { env } from '../config/env';
import { BadRequestError, NotFoundError } from './errors';
import { invalidatePlan } from './plan';

/** Months a centre can buy at once; 0 = lifetime (only when the tariff has a lifetime price). */
export const PAYABLE_MONTHS = [1, 3, 6, 12, 0] as const;

export function priceFor(
  tariff: { priceMonthly: Prisma.Decimal | number; yearlyPaidMonths: number; priceLifetime: Prisma.Decimal | number | null },
  months: number
): number {
  if (months === 0) {
    if (tariff.priceLifetime === null) throw new BadRequestError('This tariff is not sold for lifetime');
    return Number(tariff.priceLifetime);
  }
  return tariffPrice({ priceMonthly: Number(tariff.priceMonthly), yearlyPaidMonths: tariff.yearlyPaidMonths }, months);
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

const LEGACY_PLAN: Record<string, 'BASIC' | 'PRO' | 'ENTERPRISE'> = { START: 'BASIC', BUSINESS: 'PRO', PRO: 'ENTERPRISE' };

/**
 * Switch a centre to `tariff` for `months` (0 = lifetime). A paid period that is
 * still running is extended from its end; otherwise it starts today.
 */
export async function applySubscription(
  tx: Prisma.TransactionClient,
  organizationId: string,
  tariff: { id: string; code: string },
  months: number,
  now = new Date()
): Promise<{ periodStart: Date; periodEnd: Date | null }> {
  const org = await tx.organization.findUnique({
    where: { id: organizationId },
    select: { planStatus: true, subscriptionEndsAt: true, tariffId: true },
  });
  if (!org) throw new NotFoundError('Organization not found');
  const running =
    org.planStatus === 'ACTIVE' && org.subscriptionEndsAt && org.subscriptionEndsAt.getTime() > now.getTime();
  const periodStart = running ? org.subscriptionEndsAt! : now;
  const periodEnd = months === 0 ? null : addMonths(periodStart, months);
  await tx.organization.update({
    where: { id: organizationId },
    data: {
      tariffId: tariff.id,
      plan: LEGACY_PLAN[tariff.code] ?? 'PRO',
      planStatus: 'ACTIVE',
      subscriptionEndsAt: periodEnd,
      trialEndsAt: null,
    },
  });
  invalidatePlan(organizationId);
  return { periodStart, periodEnd };
}

// ── Payment receipts (private files) ──

export const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const RECEIPT_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  'image/jpeg': { ext: '.jpg', magic: (b) => b.subarray(0, 3).toString('hex') === 'ffd8ff' },
  'image/png': { ext: '.png', magic: (b) => b.subarray(0, 4).toString('hex') === '89504e47' },
  'image/webp': { ext: '.webp', magic: (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP' },
  'application/pdf': { ext: '.pdf', magic: (b) => b.subarray(0, 4).toString('ascii') === '%PDF' },
};

function receiptDir(): string {
  return path.resolve(env.PRIVATE_DIR, 'billing');
}

export async function saveReceipt(file: Express.Multer.File): Promise<{ receiptPath: string; receiptMime: string }> {
  const type = RECEIPT_TYPES[file.mimetype];
  if (!type || !type.magic(file.buffer)) throw new BadRequestError('Receipt must be a JPG, PNG, WEBP image or PDF');
  const name = `${randomBytes(16).toString('hex')}${type.ext}`;
  await mkdir(receiptDir(), { recursive: true });
  await writeFile(path.join(receiptDir(), name), file.buffer);
  return { receiptPath: name, receiptMime: file.mimetype };
}

export function sendReceipt(res: Response, payment: Pick<SubscriptionPayment, 'receiptPath' | 'receiptMime'>): void {
  if (!payment.receiptPath || !/^[a-f0-9]{32}\.(jpg|png|webp|pdf)$/.test(payment.receiptPath)) {
    throw new NotFoundError('Receipt not found');
  }
  const abs = path.join(receiptDir(), payment.receiptPath);
  if (!existsSync(abs)) throw new NotFoundError('Receipt file not found');
  res.setHeader('Content-Type', payment.receiptMime ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `inline; filename="receipt${path.extname(abs)}"`);
  res.sendFile(abs);
}

export function paymentDto(
  p: SubscriptionPayment & { organization?: { id: string; name: string; slug: string } | null }
) {
  return {
    id: p.id,
    organizationId: p.organizationId,
    organization: p.organization ?? undefined,
    tariffId: p.tariffId,
    tariffName: p.tariffName,
    months: p.months,
    amount: Number(p.amount),
    method: p.method,
    status: p.status,
    note: p.note,
    payerName: p.payerName,
    hasReceipt: Boolean(p.receiptPath),
    rejectReason: p.rejectReason,
    reviewedAt: p.reviewedAt,
    periodStart: p.periodStart,
    periodEnd: p.periodEnd,
    createdAt: p.createdAt,
  };
}

/** Payment details shown to centres on the Billing page (edited in the admin panel). */
export interface PaymentDetails {
  cardNumber?: string;
  cardHolder?: string;
  bankName?: string;
  phone?: string;
  telegram?: string;
  instructions?: string;
}

export const PAYMENT_DETAILS_KEY = 'payment_details';
