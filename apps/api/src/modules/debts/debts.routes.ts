import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, parsePagination, toMeta, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { sendCsv } from '../../lib/csv';
import { branchCondition, branchScopeOf, branchVia } from '../../lib/branch';

export const debtsRouter = Router();
debtsRouter.use(requirePermission('debts.read'));

const DEFAULT_HIGH_DEBT = 500_000;
const DUE_SOON_DAYS = 7;

// GET /api/debts?filter=overdue|due_soon|high|all&courseId&groupId&q&page
debtsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const filter = String(req.query.filter ?? 'all');
    const highThreshold = Number(req.query.minDebt ?? DEFAULT_HIGH_DEBT) || DEFAULT_HIGH_DEBT;
    const now = new Date();
    const dueSoonLimit = new Date(now.getTime() + DUE_SOON_DAYS * 24 * 60 * 60 * 1000);

    const where: Record<string, unknown> = {
      organizationId: orgId,
      status: 'ACTIVE',
      finalPrice: { gt: 0 },
      // debt > 0 → paidAmount < finalPrice (column-to-column comparison)
      paidAmount: { lt: prisma.enrollment.fields.finalPrice },
    };

    const AND: Record<string, unknown>[] = [];
    if (filter === 'overdue') AND.push({ endDate: { not: null, lt: now } });
    if (filter === 'due_soon') AND.push({ endDate: { not: null, gte: now, lte: dueSoonLimit } });
    if (filter === 'high') {
      // finalPrice - paidAmount >= threshold → finalPrice >= threshold + paidAmount
      AND.push({ finalPrice: { gte: highThreshold } });
    }
    if (typeof req.query.courseId === 'string' && req.query.courseId) where.courseId = req.query.courseId;
    if (typeof req.query.groupId === 'string' && req.query.groupId) where.groupId = req.query.groupId;
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      where.student = {
        OR: [
          { fullName: { contains: req.query.q.trim(), mode: 'insensitive' } },
          { phone: { contains: req.query.q.trim() } },
        ],
      };
    }
    const scope = branchScopeOf(req);
    if (scope) where.student = { ...((where.student as object) ?? {}), AND: [branchCondition(scope)] };
    if (AND.length) where.AND = AND;

    const [total, enrollments, totals] = await Promise.all([
      prisma.enrollment.count({ where }),
      prisma.enrollment.findMany({
        where,
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
          course: { select: { id: true, name: true } },
          group: { select: { id: true, name: true } },
          payments: {
            where: { deletedAt: null },
            orderBy: { paidAt: 'desc' },
            take: 1,
            select: { paidAt: true, amount: true },
          },
        },
        orderBy: [{ endDate: 'asc' }],
        skip,
        take,
      }),
      prisma.enrollment.findMany({
        where: { organizationId: orgId, status: 'ACTIVE', finalPrice: { gt: 0 }, ...branchVia(req, 'student') },
        select: { finalPrice: true, paidAmount: true, endDate: true },
      }),
    ]);

    const rows = enrollments.map((e) => {
      const debt = Math.max(0, Number(e.finalPrice) - Number(e.paidAmount));
      return {
        id: e.id,
        student: e.student,
        course: e.course,
        group: e.group,
        startDate: e.startDate,
        endDate: e.endDate,
        totalPrice: Number(e.finalPrice),
        paid: Number(e.paidAmount),
        debt,
        lastPayment: e.payments[0] ?? null,
        overdue: e.endDate !== null && e.endDate < now,
      };
    });
    const sorted = filter === 'high' ? rows.sort((a, b) => b.debt - a.debt) : rows;

    const totalDebt = totals.reduce((s, e) => s + Math.max(0, Number(e.finalPrice) - Number(e.paidAmount)), 0);
    const debtors = totals.filter((e) => Number(e.finalPrice) - Number(e.paidAmount) > 0);
    const overdueCount = debtors.filter((e) => e.endDate && e.endDate < now).length;

    ok(res, sorted, {
      meta: {
        ...toMeta(total, page, limit),
        totalDebt,
        debtorsCount: debtors.length,
        overdueCount,
      } as never,
    });
  })
);

// GET /api/debts/export
debtsRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const enrollments = await prisma.enrollment.findMany({
      where: {
        organizationId: orgId,
        status: 'ACTIVE',
        finalPrice: { gt: 0 },
        ...branchVia(req, 'student'),
      },
      include: {
        student: { select: { fullName: true, phone: true } },
        course: { select: { name: true } },
        group: { select: { name: true } },
      },
      take: 5000,
    });
    const rows = enrollments
      .map((e) => ({
        e,
        debt: Math.max(0, Number(e.finalPrice) - Number(e.paidAmount)),
      }))
      .filter((r) => r.debt > 0);
    sendCsv(res, 'debts', ['Student', 'Phone', 'Course', 'Group', 'Total price', 'Paid', 'Debt', 'Due date'], rows.map(({ e, debt }) => [
      e.student.fullName, e.student.phone, e.course?.name, e.group?.name,
      Number(e.finalPrice), Number(e.paidAmount), debt, e.endDate?.toISOString().slice(0, 10) ?? '',
    ]));
  })
);
