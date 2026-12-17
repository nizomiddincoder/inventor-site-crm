import { Router, type Request } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Role, NotificationType } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { notifyOrgRoles } from '../../lib/notifications';
import { orgToday } from '../../lib/org-time';
import { assertBranchAccess, branchScopeOf, branchSql } from '../../lib/branch';
import {
  applyCoinDiscount,
  assertCoinsOn,
  coinBalance,
  coinMonthStart,
  coinSettingsOf,
  coinSettingsSchema,
  discountOptions,
  inGroupSql,
  leaderboard,
  loadWallet,
  redeemReward,
  shortName,
  syncCoins,
} from '../../lib/coins';

/**
 * Coins.
 *  Staff  /api/coins (coins.read; changes coins.manage):
 *    GET  /settings, PUT /settings
 *    GET  /leaderboard?period=month|all&groupId&q&page&limit
 *    GET  /students/:id               balance + history
 *    POST /adjust {studentId, amount, note}
 *    GET  /rewards, POST /rewards, PATCH/DELETE /rewards/:id
 *    GET  /redemptions?status, POST /redemptions/:id/deliver, /redemptions/:id/cancel
 *  Student /api/portal/coins (portal.self): GET /, POST /redeem {rewardId}
 */
export const coinsRouter = Router();
coinsRouter.use(requirePermission('coins.read'));
const manage = requirePermission('coins.manage');

export const portalCoinsRouter = Router();

async function periodStart(organizationId: string, period: unknown): Promise<Date | null> {
  return period === 'all' ? null : coinMonthStart(organizationId);
}

const historySelect = {
  id: true, amount: true, kind: true, note: true, createdAt: true, sourceKey: true,
} satisfies Prisma.CoinTransactionSelect;

/** Ledger rows for display (zero-amount attendance markers left out). */
async function history(organizationId: string, studentId: string, take = 50) {
  return prisma.coinTransaction.findMany({
    where: { organizationId, studentId, NOT: { amount: 0 } },
    orderBy: { createdAt: 'desc' },
    take,
    select: historySelect,
  });
}

// ─────────────────────────────── Settings ───────────────────────────────
coinsRouter.get(
  '/settings',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { coinSettings: true } });
    ok(res, coinSettingsOf(org?.coinSettings));
  })
);

coinsRouter.put(
  '/settings',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const data = coinSettingsSchema.parse(req.body);
    const before = await prisma.organization.findUnique({ where: { id: orgId }, select: { coinSettings: true } });
    // switched on for the first time: coins are earned from today, not for past lessons
    if (data.enabled && !coinSettingsOf(before?.coinSettings).enabled && !data.startDate) {
      data.startDate = (await orgToday(orgId)).toISOString().slice(0, 10);
    }
    await prisma.organization.update({ where: { id: orgId }, data: { coinSettings: data } });
    await logActivity(
      ctx,
      { action: 'coins.settings_updated', entityType: 'Organization', entityId: orgId, meta: { before: coinSettingsOf(before?.coinSettings), after: data } },
      req.ip ?? undefined
    );
    ok(res, data, { message: 'Coin settings saved' });
  })
);

// ─────────────────────────────── Leaderboard ───────────────────────────────
coinsRouter.get(
  '/leaderboard',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    await syncCoins(orgId);
    const { page, limit, skip } = parsePagination(req.query);
    const parts: Prisma.Sql[] = [branchSql(branchScopeOf(req), Prisma.raw('s."branchId"'))];
    if (typeof req.query.groupId === 'string' && req.query.groupId) parts.push(inGroupSql(req.query.groupId));
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q) parts.push(Prisma.sql` AND (s."fullName" ILIKE ${`%${q}%`} OR s.phone ILIKE ${`%${q}%`})`);
    const from = await periodStart(orgId, req.query.period);
    const { rows, total } = await leaderboard(orgId, { from, where: Prisma.join(parts, ''), limit, offset: skip });

    const totals = await prisma.$queryRaw<{ earned: number; spent: number; pending: number }[]>`
      SELECT
        COALESCE(SUM(amount) FILTER (WHERE kind IN ('ATTENDANCE','QUIZ','MANUAL') ${from ? Prisma.sql`AND "createdAt" >= ${from}` : Prisma.empty}), 0)::int AS earned,
        COALESCE(-SUM(amount) FILTER (WHERE kind IN ('PURCHASE','REFUND') ${from ? Prisma.sql`AND "createdAt" >= ${from}` : Prisma.empty}), 0)::int AS spent,
        (SELECT COUNT(*)::int FROM "CoinRedemption" WHERE "organizationId" = ${orgId} AND status = 'PENDING') AS pending
      FROM "CoinTransaction" WHERE "organizationId" = ${orgId}`;

    ok(
      res,
      { rows: rows.map((r, i) => ({ ...r, rank: skip + i + 1 })), from, totals: totals[0] },
      { meta: toMeta(total, page, limit) }
    );
  })
);

// ─────────────────────────────── One student ───────────────────────────────
coinsRouter.get(
  '/students/:id',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const student = await prisma.student.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
      select: { id: true, fullName: true, branchId: true },
    });
    if (!student) throw new NotFoundError('Student not found');
    assertBranchAccess(req, student.branchId);
    await syncCoins(orgId, student.id);
    const wallet = await loadWallet(orgId, student.id);
    const [discounts, rows, redemptions] = await Promise.all([
      discountOptions(orgId, student.id, wallet.balance),
      history(orgId, student.id, 100),
      prisma.coinRedemption.findMany({ where: { studentId: student.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    ok(res, { student: { id: student.id, fullName: student.fullName }, ...wallet, discounts, history: rows, redemptions });
  })
);

// ─────────────────────────────── Coins → course discount ───────────────────────────────
const discountSchema = z.object({ enrollmentId: z.string().min(1) });

coinsRouter.post(
  '/students/:id/discount',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const { enrollmentId } = discountSchema.parse(req.body);
    const student = await prisma.student.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
      select: { id: true, branchId: true },
    });
    if (!student) throw new NotFoundError('Student not found');
    assertBranchAccess(req, student.branchId);
    await syncCoins(orgId, student.id);
    const done = await applyCoinDiscount(orgId, student.id, enrollmentId, ctx.id);
    await logActivity(ctx, { action: 'coins.discount', entityType: 'Enrollment', entityId: enrollmentId, meta: { coins: done.coins, value: done.value } }, req.ip ?? undefined);
    ok(res, done, { message: 'Coins turned into a discount' });
  })
);

// ─────────────────────────────── Manual award / fine ───────────────────────────────
const adjustSchema = z.object({
  studentId: z.string().min(1),
  amount: z.coerce.number().int().min(-10000).max(10000).refine((v) => v !== 0, 'Amount cannot be zero'),
  note: z.string().trim().min(1, 'Reason is required').max(200),
});

coinsRouter.post(
  '/adjust',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const data = adjustSchema.parse(req.body);
    await assertCoinsOn(orgId);
    const student = await prisma.student.findFirst({
      where: { id: data.studentId, organizationId: orgId, deletedAt: null },
      select: { id: true, fullName: true, branchId: true },
    });
    if (!student) throw new NotFoundError('Student not found');
    assertBranchAccess(req, student.branchId);
    const tx = await prisma.coinTransaction.create({
      data: { organizationId: orgId, studentId: student.id, amount: data.amount, kind: 'MANUAL', note: data.note, createdById: ctx.id },
    });
    await logActivity(
      ctx,
      { action: 'coins.adjusted', entityType: 'Student', entityId: student.id, meta: { amount: data.amount, note: data.note } },
      req.ip ?? undefined
    );
    created(res, { ...tx, balance: await coinBalance(orgId, student.id) }, 'Coins updated');
  })
);

// ─────────────────────────────── Gift shop ───────────────────────────────
const rewardSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullish(),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v.startsWith('/uploads/') || v.startsWith('https://'), 'Image must be an uploaded file or an https link')
    .nullish(),
  price: z.coerce.number().int().min(1).max(1_000_000),
  stock: z.coerce.number().int().min(0).max(100_000).nullish(),
  isActive: z.boolean().optional(),
  position: z.coerce.number().int().min(0).max(10_000).optional(),
});

coinsRouter.get(
  '/rewards',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const rewards = await prisma.coinReward.findMany({
      where: { organizationId: orgId, deletedAt: null },
      orderBy: [{ isActive: 'desc' }, { position: 'asc' }, { price: 'asc' }],
      include: { _count: { select: { redemptions: { where: { status: { not: 'CANCELLED' } } } } } },
    });
    ok(res, rewards.map(({ _count, ...r }) => ({ ...r, sold: _count.redemptions })));
  })
);

coinsRouter.post(
  '/rewards',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const data = rewardSchema.parse(req.body);
    const reward = await prisma.coinReward.create({
      data: {
        organizationId: orgId,
        name: data.name,
        description: data.description || null,
        imageUrl: data.imageUrl || null,
        price: data.price,
        stock: data.stock ?? null,
        isActive: data.isActive ?? true,
        position: data.position ?? 0,
      },
    });
    await logActivity(ctx, { action: 'coins.reward_created', entityType: 'CoinReward', entityId: reward.id, meta: { name: reward.name, price: reward.price } }, req.ip ?? undefined);
    created(res, reward, 'Gift added');
  })
);

coinsRouter.patch(
  '/rewards/:id',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const existing = await prisma.coinReward.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!existing) throw new NotFoundError('Gift not found');
    const data = rewardSchema.partial().parse(req.body);
    const reward = await prisma.coinReward.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description || null }),
        ...(data.imageUrl !== undefined && { imageUrl: data.imageUrl || null }),
        ...(data.price !== undefined && { price: data.price }),
        ...(data.stock !== undefined && { stock: data.stock ?? null }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
        ...(data.position !== undefined && { position: data.position }),
      },
    });
    await logActivity(
      ctx,
      {
        action: 'coins.reward_updated',
        entityType: 'CoinReward',
        entityId: reward.id,
        meta: { before: { name: existing.name, price: existing.price, stock: existing.stock, isActive: existing.isActive }, after: data },
      },
      req.ip ?? undefined
    );
    ok(res, reward, { message: 'Gift updated' });
  })
);

coinsRouter.delete(
  '/rewards/:id',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const existing = await prisma.coinReward.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!existing) throw new NotFoundError('Gift not found');
    await prisma.coinReward.update({ where: { id: existing.id }, data: { deletedAt: new Date(), isActive: false } });
    await logActivity(ctx, { action: 'coins.reward_deleted', entityType: 'CoinReward', entityId: existing.id, meta: { name: existing.name } }, req.ip ?? undefined);
    ok(res, { id: existing.id }, { message: 'Gift deleted' });
  })
);

// ─────────────────────────────── Purchases ───────────────────────────────
coinsRouter.get(
  '/redemptions',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const { page, limit, skip } = parsePagination(req.query);
    const status = typeof req.query.status === 'string' && ['PENDING', 'DELIVERED', 'CANCELLED'].includes(req.query.status)
      ? (req.query.status as 'PENDING' | 'DELIVERED' | 'CANCELLED')
      : undefined;
    const scope = branchScopeOf(req);
    const where: Prisma.CoinRedemptionWhereInput = {
      organizationId: orgId,
      ...(status && { status }),
      ...(scope && {
        student: scope.includeUnassigned
          ? { OR: [{ branchId: { in: scope.ids } }, { branchId: null }] }
          : { branchId: { in: scope.ids } },
      }),
    };
    const [rows, total] = await Promise.all([
      prisma.coinRedemption.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
          reward: { select: { imageUrl: true } },
        },
      }),
      prisma.coinRedemption.count({ where }),
    ]);
    ok(res, rows, { meta: toMeta(total, page, limit) });
  })
);

async function loadRedemption(req: Request, orgId: string) {
  const r = await prisma.coinRedemption.findFirst({
    where: { id: req.params.id, organizationId: orgId },
    include: { student: { select: { fullName: true, branchId: true } } },
  });
  if (!r) throw new NotFoundError('Order not found');
  assertBranchAccess(req, r.student.branchId);
  return r;
}

coinsRouter.post(
  '/redemptions/:id/deliver',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const r = await loadRedemption(req, orgId);
    const done = await prisma.coinRedemption.updateMany({
      where: { id: r.id, status: 'PENDING' },
      data: { status: 'DELIVERED', handledById: ctx.id, handledAt: new Date() },
    });
    if (done.count !== 1) throw new BadRequestError('The order was already handled');
    await logActivity(ctx, { action: 'coins.redemption_delivered', entityType: 'CoinRedemption', entityId: r.id, meta: { student: r.student.fullName, reward: r.rewardName } }, req.ip ?? undefined);
    ok(res, { id: r.id, status: 'DELIVERED' }, { message: 'Marked as handed over' });
  })
);

const cancelSchema = z.object({ note: z.string().trim().max(200).optional() });

coinsRouter.post(
  '/redemptions/:id/cancel',
  manage,
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const { note } = cancelSchema.parse(req.body ?? {});
    const r = await loadRedemption(req, orgId);
    await prisma.$transaction(async (tx) => {
      const done = await tx.coinRedemption.updateMany({
        where: { id: r.id, status: 'PENDING' },
        data: { status: 'CANCELLED', handledById: ctx.id, handledAt: new Date(), note: note || null },
      });
      if (done.count !== 1) throw new BadRequestError('The order was already handled');
      await tx.coinTransaction.create({
        data: { organizationId: orgId, studentId: r.studentId, amount: r.price, kind: 'REFUND', sourceKey: `refund:${r.id}`, note: r.rewardName, createdById: ctx.id },
      });
      await tx.coinReward.updateMany({ where: { id: r.rewardId, stock: { not: null } }, data: { stock: { increment: 1 } } });
    });
    await logActivity(ctx, { action: 'coins.redemption_cancelled', entityType: 'CoinRedemption', entityId: r.id, meta: { student: r.student.fullName, reward: r.rewardName, refunded: r.price, note } }, req.ip ?? undefined);
    ok(res, { id: r.id, status: 'CANCELLED' }, { message: 'Order cancelled, coins returned' });
  })
);

// ─────────────────────────────── Student side ───────────────────────────────
async function portalStudent(req: Request) {
  const studentId = req.user!.studentId;
  if (!studentId) throw new NotFoundError('Student not found');
  const student = await prisma.student.findFirst({
    where: { id: studentId, deletedAt: null },
    select: { id: true, organizationId: true, fullName: true },
  });
  if (!student) throw new NotFoundError('Student not found');
  return student;
}

portalCoinsRouter.get(
  '/coins',
  asyncHandler(async (req, res) => {
    const student = await portalStudent(req);
    const orgId = student.organizationId;
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { coinSettings: true } });
    const settings = coinSettingsOf(org?.coinSettings);
    await syncCoins(orgId, student.id);
    const from = await coinMonthStart(orgId);

    const groups = await prisma.enrollment.findMany({
      where: { studentId: student.id, status: 'ACTIVE', groupId: { not: null } },
      select: { group: { select: { id: true, name: true, color: true } } },
    });
    const uniqueGroups = [...new Map(groups.map((g) => [g.group!.id, g.group!])).values()];

    const wallet = await loadWallet(orgId, student.id);
    const names = await prisma.enrollment.findMany({
      where: { studentId: student.id, status: 'ACTIVE', groupId: { not: null } },
      select: { id: true, course: { select: { name: true } }, group: { select: { name: true } } },
    });
    const courses = names.flatMap((n) => {
      const course = wallet.courses.find((c) => c.enrollmentId === n.id);
      return course ? [{ ...course, course: n.course.name, group: n.group?.name ?? null }] : [];
    });

    const [discounts, rows, rewards, redemptions, earnedMonth, boards] = await Promise.all([
      discountOptions(orgId, student.id, wallet.balance),
      history(orgId, student.id, 50),
      prisma.coinReward.findMany({
        where: { organizationId: orgId, deletedAt: null, isActive: true },
        orderBy: [{ position: 'asc' }, { price: 'asc' }],
        select: { id: true, name: true, description: true, imageUrl: true, price: true, stock: true },
      }),
      prisma.coinRedemption.findMany({
        where: { studentId: student.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, rewardName: true, price: true, status: true, note: true, createdAt: true, handledAt: true },
      }),
      prisma.coinTransaction.aggregate({
        where: { organizationId: orgId, studentId: student.id, kind: { in: ['ATTENDANCE', 'QUIZ', 'MANUAL'] }, createdAt: { gte: from } },
        _sum: { amount: true },
      }),
      Promise.all(
        uniqueGroups.slice(0, 5).map(async (g) => {
          const { rows: board } = await leaderboard(orgId, { from, where: inGroupSql(g.id), limit: 100 });
          const myIndex = board.findIndex((r) => r.id === student.id);
          return {
            group: g,
            myRank: myIndex >= 0 ? myIndex + 1 : null,
            size: board.length,
            // Other students see only short names and monthly coins.
            top: board.slice(0, 10).map((r, i) => ({ rank: i + 1, name: r.id === student.id ? r.fullName : shortName(r.fullName), earned: r.earned, me: r.id === student.id })),
          };
        })
      ),
    ]);

    ok(res, {
      enabled: settings.enabled,
      rules: { present: settings.present, late: settings.late, excused: settings.excused, quizPassed: settings.quizPassed, quizPerfect: settings.quizPerfect },
      targetPercent: settings.targetPercent,
      bonusPercent: settings.bonusPercent,
      stepPercent: settings.stepPercent,
      coinValue: settings.coinValue,
      maxDiscountPercent: settings.maxDiscountPercent,
      balance: wallet.balance,
      expiring: wallet.expiring,
      courses,
      discounts,
      earnedThisMonth: earnedMonth._sum.amount ?? 0,
      history: rows,
      rewards,
      redemptions,
      leaderboards: boards,
    });
  })
);

portalCoinsRouter.post(
  '/coins/discount',
  asyncHandler(async (req, res) => {
    const student = await portalStudent(req);
    const { enrollmentId } = discountSchema.parse(req.body);
    await syncCoins(student.organizationId, student.id);
    const done = await applyCoinDiscount(student.organizationId, student.id, enrollmentId, req.user!.id);
    await logActivity(req.user!, { action: 'coins.discount', entityType: 'Enrollment', entityId: enrollmentId, meta: { coins: done.coins, value: done.value } }, req.ip ?? undefined);
    await notifyOrgRoles(student.organizationId, [Role.ORG_ADMIN, Role.MANAGER], {
      type: NotificationType.SYSTEM,
      title: 'Coin discount',
      message: `${student.fullName}: ${done.coins} coin = ${done.value} so'm (${done.course})`,
      entityType: 'Enrollment',
      entityId: enrollmentId,
    });
    ok(res, done, { message: 'Coins turned into a discount' });
  })
);

const redeemSchema = z.object({ rewardId: z.string().min(1) });

portalCoinsRouter.post(
  '/coins/redeem',
  asyncHandler(async (req, res) => {
    const student = await portalStudent(req);
    const settings = coinSettingsOf(
      (await prisma.organization.findUnique({ where: { id: student.organizationId }, select: { coinSettings: true } }))?.coinSettings
    );
    if (!settings.enabled) throw new BadRequestError('The coin shop is turned off');
    const { rewardId } = redeemSchema.parse(req.body);
    await syncCoins(student.organizationId, student.id);
    const { redemption, balance } = await redeemReward(student.organizationId, student.id, rewardId);
    await logActivity(
      req.user!,
      { action: 'coins.redeemed', entityType: 'CoinRedemption', entityId: redemption.id, meta: { reward: redemption.rewardName, price: redemption.price } },
      req.ip ?? undefined
    );
    await notifyOrgRoles(student.organizationId, [Role.ORG_ADMIN, Role.MANAGER], {
      type: NotificationType.SYSTEM,
      title: 'Coin shop order',
      message: `${student.fullName}: ${redemption.rewardName} (${redemption.price} coin)`,
      entityType: 'CoinRedemption',
      entityId: redemption.id,
    });
    created(res, { redemption, balance }, 'Order placed');
  })
);
