import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ALL_PLAN_FEATURES, Role } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler } from '../../lib/response';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { blockReasonFor } from '../../lib/org-access';
import { invalidatePlan, planUsage } from '../../lib/plan';
import {
  PAYABLE_MONTHS,
  PAYMENT_DETAILS_KEY,
  addMonths,
  applySubscription,
  paymentDto,
  priceFor,
  sendReceipt,
} from '../../lib/subscription';
import { publicTariff } from '../auth/auth.routes';

/**
 * /api/platform — the platform owner's admin panel (SUPER_ADMIN, `orgs.manage`):
 * registered centres, subscription payments (confirm / reject), tariff catalog,
 * payment details shown to centres.
 */
export const platformRouter = Router();

const DAY = 24 * 60 * 60 * 1000;

function endsAtOf(o: { planStatus: string; trialEndsAt: Date | null; subscriptionEndsAt: Date | null }): Date | null {
  return o.planStatus === 'TRIAL' ? o.trialEndsAt : o.planStatus === 'ACTIVE' ? o.subscriptionEndsAt : null;
}

function daysLeft(d: Date | null): number | null {
  return d ? Math.ceil((d.getTime() - Date.now()) / DAY) : null;
}

// GET /api/platform/stats
platformRouter.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const orgs = await prisma.organization.findMany({
      where: { deletedAt: null },
      select: { planStatus: true, trialEndsAt: true, subscriptionEndsAt: true, createdAt: true },
    });
    const [pending, revenueMonth, revenueTotal] = await Promise.all([
      prisma.subscriptionPayment.count({ where: { status: 'PENDING' } }),
      prisma.subscriptionPayment.aggregate({ _sum: { amount: true }, where: { status: 'CONFIRMED', reviewedAt: { gte: monthStart } } }),
      prisma.subscriptionPayment.aggregate({ _sum: { amount: true }, where: { status: 'CONFIRMED' } }),
    ]);
    const signups: Record<string, number> = {};
    for (let i = 29; i >= 0; i--) signups[new Date(now.getTime() - i * DAY).toISOString().slice(0, 10)] = 0;
    let trial = 0, active = 0, blocked = 0, suspended = 0, endingSoon = 0;
    for (const o of orgs) {
      const reason = blockReasonFor(o, now);
      if (o.planStatus === 'SUSPENDED') suspended++;
      else if (reason) blocked++;
      else if (o.planStatus === 'TRIAL') trial++;
      else active++;
      const left = daysLeft(endsAtOf(o));
      if (!reason && left !== null && left <= 3) endingSoon++;
      const day = o.createdAt.toISOString().slice(0, 10);
      if (day in signups) signups[day]++;
    }
    ok(res, {
      total: orgs.length,
      trial,
      active,
      blocked,
      suspended,
      endingSoon,
      pendingPayments: pending,
      revenueMonth: Number(revenueMonth._sum.amount ?? 0),
      revenueTotal: Number(revenueTotal._sum.amount ?? 0),
      signups: Object.entries(signups).map(([date, count]) => ({ date, count })),
    });
  })
);

// GET /api/platform/organizations?q=&status=trial|active|blocked|suspended|ending
platformRouter.get(
  '/organizations',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const where: Prisma.OrganizationWhereInput = { deletedAt: null };
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
        { users: { some: { deletedAt: null, OR: [{ email: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }, { fullName: { contains: q, mode: 'insensitive' } }] } } },
      ];
    }
    const orgs = await prisma.organization.findMany({
      where,
      include: {
        tariff: { select: { id: true, code: true, name: true } },
        _count: {
          select: {
            users: { where: { deletedAt: null, role: { notIn: ['STUDENT', 'GUEST'] } } },
            students: { where: { deletedAt: null } },
            groups: { where: { deletedAt: null } },
            subscriptionPayments: { where: { status: 'PENDING' } },
          },
        },
        users: {
          where: { role: Role.ORG_ADMIN, deletedAt: null },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { fullName: true, email: true, phone: true, lastLoginAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const lastLogins = await prisma.user.groupBy({
      by: ['organizationId'],
      where: { organizationId: { in: orgs.map((o) => o.id) }, deletedAt: null },
      _max: { lastLoginAt: true },
    });
    const lastLoginOf = new Map(lastLogins.map((l) => [l.organizationId, l._max.lastLoginAt]));
    const now = new Date();
    let rows = orgs.map((o) => {
      const endsAt = endsAtOf(o);
      const reason = blockReasonFor(o, now);
      return {
        id: o.id,
        name: o.name,
        slug: o.slug,
        phone: o.phone,
        planStatus: o.planStatus,
        tariff: o.tariff,
        trialEndsAt: o.trialEndsAt,
        subscriptionEndsAt: o.subscriptionEndsAt,
        endsAt,
        daysLeft: daysLeft(endsAt),
        lifetime: o.planStatus === 'ACTIVE' && !o.subscriptionEndsAt,
        accessBlocked: reason,
        createdAt: o.createdAt,
        lastActivityAt: lastLoginOf.get(o.id) ?? null,
        owner: o.users[0] ?? null,
        usersCount: o._count.users,
        studentsCount: o._count.students,
        groupsCount: o._count.groups,
        pendingPayments: o._count.subscriptionPayments,
      };
    });
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    if (status === 'trial') rows = rows.filter((r) => r.planStatus === 'TRIAL' && !r.accessBlocked);
    if (status === 'active') rows = rows.filter((r) => r.planStatus === 'ACTIVE' && !r.accessBlocked);
    if (status === 'blocked') rows = rows.filter((r) => r.accessBlocked && r.planStatus !== 'SUSPENDED');
    if (status === 'suspended') rows = rows.filter((r) => r.planStatus === 'SUSPENDED');
    if (status === 'ending') rows = rows.filter((r) => !r.accessBlocked && r.daysLeft !== null && r.daysLeft <= 3);
    if (status === 'pending') rows = rows.filter((r) => r.pendingPayments > 0);
    ok(res, rows);
  })
);

async function getOrg(id: string) {
  const org = await prisma.organization.findFirst({ where: { id, deletedAt: null }, include: { tariff: true } });
  if (!org) throw new NotFoundError('Organization not found');
  return org;
}

// GET /api/platform/organizations/:id — everything about one centre.
platformRouter.get(
  '/organizations/:id',
  asyncHandler(async (req, res) => {
    const org = await getOrg(req.params.id);
    const id = org.id;
    const monthAgo = new Date(Date.now() - 30 * DAY);
    const [staff, usage, counts, studentPayments, payments, activity] = await Promise.all([
      prisma.user.findMany({
        where: { organizationId: id, deletedAt: null, role: { notIn: ['STUDENT', 'GUEST'] } },
        orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, lastLoginAt: true, createdAt: true },
      }),
      planUsage(id),
      Promise.all([
        prisma.student.count({ where: { organizationId: id, deletedAt: null } }),
        prisma.lead.count({ where: { organizationId: id, deletedAt: null } }),
        prisma.group.count({ where: { organizationId: id, deletedAt: null } }),
        prisma.teacher.count({ where: { organizationId: id, deletedAt: null } }),
        prisma.course.count({ where: { organizationId: id, deletedAt: null } }),
        prisma.lesson.count({ where: { organizationId: id } }),
        prisma.student.count({ where: { organizationId: id, deletedAt: null, createdAt: { gte: monthAgo } } }),
        prisma.activityLog.count({ where: { organizationId: id, createdAt: { gte: monthAgo } } }),
      ]),
      prisma.payment.aggregate({ _sum: { amount: true }, _count: true, where: { organizationId: id, deletedAt: null } }),
      prisma.subscriptionPayment.findMany({ where: { organizationId: id }, orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.activityLog.findMany({
        where: { organizationId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, action: true, entityType: true, createdAt: true, user: { select: { fullName: true } } },
      }),
    ]);
    const [students, leads, groups, teachers, courses, lessons, newStudents30, actions30] = counts;
    const endsAt = endsAtOf(org);
    ok(res, {
      id: org.id,
      name: org.name,
      slug: org.slug,
      phone: org.phone,
      address: org.address,
      logoUrl: org.logoUrl,
      createdAt: org.createdAt,
      planStatus: org.planStatus,
      tariff: org.tariff ? publicTariff(org.tariff) : null,
      trialStartsAt: org.trialStartsAt,
      trialEndsAt: org.trialEndsAt,
      subscriptionEndsAt: org.subscriptionEndsAt,
      endsAt,
      daysLeft: daysLeft(endsAt),
      lifetime: org.planStatus === 'ACTIVE' && !org.subscriptionEndsAt,
      accessBlocked: blockReasonFor(org),
      owner: staff.find((u) => u.role === 'ORG_ADMIN') ?? null,
      staff,
      usage,
      stats: {
        students,
        leads,
        groups,
        teachers,
        courses,
        lessons,
        newStudents30,
        actions30,
        studentPaymentsCount: studentPayments._count,
        studentPaymentsSum: Number(studentPayments._sum.amount ?? 0),
      },
      payments: payments.map((p) => paymentDto(p)),
      activity,
    });
  })
);

const orgPatchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  tariffId: z.string().min(1).max(64).nullable().optional(),
  planStatus: z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED']).optional(),
  /** ISO date; null = no end (lifetime). Used with ACTIVE. */
  subscriptionEndsAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  trialEndsAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  extendTrialDays: z.coerce.number().int().min(1).max(365).optional(),
  /** Add N months of paid access (from the current end if it is still running). */
  extendMonths: z.coerce.number().int().min(1).max(120).optional(),
});

function endOfDay(s: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T23:59:59.000+05:00`) : new Date(s);
}

// PATCH /api/platform/organizations/:id — manual control of tariff and access.
platformRouter.patch(
  '/organizations/:id',
  asyncHandler(async (req, res) => {
    const input = orgPatchSchema.parse(req.body);
    const org = await getOrg(req.params.id);
    const now = new Date();
    const data: Prisma.OrganizationUncheckedUpdateInput = {};
    if (input.name) data.name = input.name;
    if (input.tariffId !== undefined) {
      if (input.tariffId) {
        const t = await prisma.tariff.findUnique({ where: { id: input.tariffId }, select: { id: true } });
        if (!t) throw new NotFoundError('Tariff not found');
      }
      data.tariffId = input.tariffId;
    }
    if (input.planStatus) data.planStatus = input.planStatus;
    if (input.extendTrialDays) {
      const base = org.trialEndsAt && org.trialEndsAt > now ? org.trialEndsAt : now;
      data.planStatus = 'TRIAL';
      data.trialEndsAt = new Date(base.getTime() + input.extendTrialDays * DAY);
    }
    if (input.trialEndsAt) {
      data.planStatus = 'TRIAL';
      data.trialEndsAt = endOfDay(input.trialEndsAt);
    }
    if (input.extendMonths) {
      const running = org.planStatus === 'ACTIVE' && org.subscriptionEndsAt && org.subscriptionEndsAt > now;
      data.planStatus = 'ACTIVE';
      data.subscriptionEndsAt = addMonths(running ? org.subscriptionEndsAt! : now, input.extendMonths);
    }
    if (input.subscriptionEndsAt !== undefined) {
      data.planStatus = 'ACTIVE';
      data.subscriptionEndsAt = input.subscriptionEndsAt === null ? null : endOfDay(input.subscriptionEndsAt);
    }
    if (data.planStatus === 'ACTIVE' && org.planStatus === 'TRIAL') data.trialEndsAt = null;
    const updated = await prisma.organization.update({ where: { id: org.id }, data });
    invalidatePlan(org.id);
    await logActivity(
      req.user!,
      { action: 'platform.organization_updated', entityType: 'Organization', entityId: org.id, meta: input as Record<string, unknown> },
      req.ip ?? undefined
    );
    ok(res, { id: updated.id }, { message: 'Organization updated' });
  })
);

// ── Subscription payments ──

// GET /api/platform/payments?status=PENDING|CONFIRMED|REJECTED&organizationId=
platformRouter.get(
  '/payments',
  asyncHandler(async (req, res) => {
    const status = z.enum(['PENDING', 'CONFIRMED', 'REJECTED']).optional().parse(req.query.status || undefined);
    const organizationId = typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined;
    const payments = await prisma.subscriptionPayment.findMany({
      where: { status, organizationId },
      include: { organization: { select: { id: true, name: true, slug: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    ok(res, payments.map((p) => paymentDto(p)));
  })
);

platformRouter.get(
  '/payments/:id/receipt',
  asyncHandler(async (req, res) => {
    const p = await prisma.subscriptionPayment.findUnique({ where: { id: req.params.id } });
    if (!p) throw new NotFoundError('Payment not found');
    sendReceipt(res, p);
  })
);

// POST /api/platform/payments/:id/confirm { months?, amount? } → centre gets the tariff.
platformRouter.post(
  '/payments/:id/confirm',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        months: z.coerce.number().int().refine((m) => (PAYABLE_MONTHS as readonly number[]).includes(m) || (m >= 1 && m <= 120)).optional(),
        amount: z.coerce.number().min(0).max(1_000_000_000).optional(),
      })
      .parse(req.body ?? {});
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.subscriptionPayment.updateMany({
        where: { id: req.params.id, status: 'PENDING' },
        data: { status: 'CONFIRMED', reviewedById: req.user!.id, reviewedAt: new Date() },
      });
      if (claimed.count === 0) throw new ConflictError('Payment is not pending');
      const p = await tx.subscriptionPayment.findUniqueOrThrow({ where: { id: req.params.id } });
      const tariff = p.tariffId ? await tx.tariff.findUnique({ where: { id: p.tariffId } }) : null;
      if (!tariff) throw new BadRequestError('The tariff of this payment no longer exists');
      const months = input.months ?? p.months;
      const period = await applySubscription(tx, p.organizationId, tariff, months);
      return tx.subscriptionPayment.update({
        where: { id: p.id },
        data: { months, amount: input.amount ?? p.amount, periodStart: period.periodStart, periodEnd: period.periodEnd },
      });
    });
    await logActivity(
      req.user!,
      { action: 'platform.payment_confirmed', entityType: 'SubscriptionPayment', entityId: result.id, meta: { organizationId: result.organizationId, months: result.months, amount: Number(result.amount) } },
      req.ip ?? undefined
    );
    ok(res, paymentDto(result), { message: 'Payment confirmed' });
  })
);

// POST /api/platform/payments/:id/reject { reason }
platformRouter.post(
  '/payments/:id/reject',
  asyncHandler(async (req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(2).max(500) }).parse(req.body);
    const claimed = await prisma.subscriptionPayment.updateMany({
      where: { id: req.params.id, status: 'PENDING' },
      data: { status: 'REJECTED', rejectReason: reason, reviewedById: req.user!.id, reviewedAt: new Date() },
    });
    if (claimed.count === 0) throw new ConflictError('Payment is not pending');
    await logActivity(req.user!, { action: 'platform.payment_rejected', entityType: 'SubscriptionPayment', entityId: req.params.id }, req.ip ?? undefined);
    ok(res, { rejected: true }, { message: 'Payment rejected' });
  })
);

// POST /api/platform/organizations/:id/payments — record money received outside the app
// (cash, direct transfer) and switch the centre on at once.
platformRouter.post(
  '/organizations/:id/payments',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        tariffId: z.string().min(1).max(64),
        months: z.coerce.number().int().min(0).max(120),
        amount: z.coerce.number().min(0).max(1_000_000_000).optional(),
        method: z.enum(['CARD', 'TRANSFER', 'CASH', 'OTHER']).default('CASH'),
        note: z.string().trim().max(1000).optional().nullable(),
      })
      .parse(req.body);
    const org = await getOrg(req.params.id);
    const tariff = await prisma.tariff.findUnique({ where: { id: input.tariffId } });
    if (!tariff) throw new NotFoundError('Tariff not found');
    const amount = input.amount ?? priceFor(tariff, input.months);
    const payment = await prisma.$transaction(async (tx) => {
      const period = await applySubscription(tx, org.id, tariff, input.months);
      return tx.subscriptionPayment.create({
        data: {
          organizationId: org.id,
          tariffId: tariff.id,
          tariffName: tariff.name,
          months: input.months,
          amount,
          method: input.method,
          note: input.note || null,
          status: 'CONFIRMED',
          createdById: req.user!.id,
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
        },
      });
    });
    await logActivity(req.user!, { action: 'platform.payment_recorded', entityType: 'SubscriptionPayment', entityId: payment.id, meta: { organizationId: org.id } }, req.ip ?? undefined);
    created(res, paymentDto(payment), 'Payment recorded');
  })
);

// ── Tariff catalog ──

const tariffSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,30}$/, 'Code: A-Z, 0-9, _'),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(500).nullable().optional(),
  priceMonthly: z.coerce.number().min(0).max(1_000_000_000),
  yearlyPaidMonths: z.coerce.number().int().min(1).max(12).default(10),
  priceLifetime: z.coerce.number().min(0).max(10_000_000_000).nullable().optional(),
  maxStudents: z.coerce.number().int().min(1).max(1_000_000).nullable().optional(),
  maxBranches: z.coerce.number().int().min(1).max(10_000).nullable().optional(),
  maxUsers: z.coerce.number().int().min(1).max(100_000).nullable().optional(),
  features: z.array(z.enum(ALL_PLAN_FEATURES as [string, ...string[]])).default([]),
  highlighted: z.boolean().default(false),
  isActive: z.boolean().default(true),
  position: z.coerce.number().int().min(0).max(1000).default(0),
});

platformRouter.get(
  '/tariffs',
  asyncHandler(async (_req, res) => {
    const tariffs = await prisma.tariff.findMany({
      orderBy: [{ position: 'asc' }, { priceMonthly: 'asc' }],
      include: { _count: { select: { organizations: { where: { deletedAt: null } } } } },
    });
    ok(res, tariffs.map((t) => ({ ...publicTariff(t), organizationsCount: t._count.organizations })));
  })
);

platformRouter.post(
  '/tariffs',
  asyncHandler(async (req, res) => {
    const input = tariffSchema.parse(req.body);
    const exists = await prisma.tariff.findUnique({ where: { code: input.code }, select: { id: true } });
    if (exists) throw new ConflictError('A tariff with this code already exists');
    const t = await prisma.tariff.create({ data: input });
    invalidatePlan();
    await logActivity(req.user!, { action: 'platform.tariff_created', entityType: 'Tariff', entityId: t.id }, req.ip ?? undefined);
    created(res, publicTariff(t), 'Tariff created');
  })
);

platformRouter.patch(
  '/tariffs/:id',
  asyncHandler(async (req, res) => {
    const input = tariffSchema.partial().parse(req.body);
    const t0 = await prisma.tariff.findUnique({ where: { id: req.params.id } });
    if (!t0) throw new NotFoundError('Tariff not found');
    if (input.code && input.code !== t0.code) {
      const exists = await prisma.tariff.findUnique({ where: { code: input.code }, select: { id: true } });
      if (exists) throw new ConflictError('A tariff with this code already exists');
    }
    const t = await prisma.tariff.update({ where: { id: t0.id }, data: input });
    invalidatePlan();
    await logActivity(req.user!, { action: 'platform.tariff_updated', entityType: 'Tariff', entityId: t.id, meta: input as Record<string, unknown> }, req.ip ?? undefined);
    ok(res, publicTariff(t), { message: 'Tariff updated' });
  })
);

// ── Payment details shown to centres ──

const detailsSchema = z.object({
  cardNumber: z.string().trim().max(40).optional(),
  cardHolder: z.string().trim().max(120).optional(),
  bankName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  telegram: z.string().trim().max(60).optional(),
  instructions: z.string().trim().max(2000).optional(),
});

platformRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const row = await prisma.platformSetting.findUnique({ where: { key: PAYMENT_DETAILS_KEY } });
    ok(res, { paymentDetails: row?.value ?? {} });
  })
);

platformRouter.put(
  '/settings',
  asyncHandler(async (req, res) => {
    const paymentDetails = detailsSchema.parse(req.body?.paymentDetails ?? {});
    await prisma.platformSetting.upsert({
      where: { key: PAYMENT_DETAILS_KEY },
      create: { key: PAYMENT_DETAILS_KEY, value: paymentDetails },
      update: { value: paymentDetails },
    });
    await logActivity(req.user!, { action: 'platform.settings_updated', entityType: 'PlatformSetting', entityId: PAYMENT_DETAILS_KEY }, req.ip ?? undefined);
    ok(res, { paymentDetails }, { message: 'Settings saved' });
  })
);
