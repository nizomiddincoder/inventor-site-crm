import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId, parseDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { sendCsv } from '../../lib/csv';
import { assertBranch, branchCondition, branchForCreate, branchScopeOf } from '../../lib/branch';
import { hasPermission } from '../../types';
import { PaymentMethod, zonedInstant } from '@edu-crm/shared';
import { orgTimezone, orgToday } from '../../lib/org-time';
import type { Prisma } from '@prisma/client';

/**
 * Expenses (xarajatlar): who received the money (payee), where (branch, null = whole
 * center), what for (category + description), how (method) and who entered it.
 *
 *  - expenses.read / expenses.write — Super admin and branch Admins (own branches only).
 *  - expenses.manage — edit/delete any expense, manage categories (Super admin).
 *    The author may correct their own entry for 24 hours.
 *  - Salaries (salary categories, payee = teacher / staff) need teachers.salary.
 */
export const expensesRouter = Router();
expensesRouter.use(requirePermission('expenses.read'));

export const expenseCategoriesRouter = Router();
expenseCategoriesRouter.use(requirePermission('expenses.read'));

const PAYEE_TYPES = ['TEACHER', 'STAFF', 'VENDOR', 'OTHER'] as const;
type PayeeType = (typeof PAYEE_TYPES)[number];
const SALARY_PAYEES: PayeeType[] = ['TEACHER', 'STAFF'];
const OWN_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

const DEFAULT_CATEGORIES: { name: string; color: string; isSalary?: boolean }[] = [
  { name: 'Ijara', color: '#6366f1' },
  { name: 'Maosh', color: '#35b37a', isSalary: true },
  { name: 'Kommunal xizmatlar', color: '#0ea5e9' },
  { name: 'Reklama va marketing', color: '#ec4899' },
  { name: 'Jihozlar va texnika', color: '#f59e0b' },
  { name: "Ofis va xo'jalik", color: '#8b5cf6' },
  { name: 'Internet va aloqa', color: '#14b8a6' },
  { name: "Soliq va to'lovlar", color: '#ef4444' },
  { name: 'Boshqa', color: '#94a3b8' },
];

const canSeeSalary = (req: Request) => hasPermission(req.user!, 'teachers.salary');

/**
 * Branch filter for expenses. Unlike students/leads, branch-restricted staff do NOT
 * see center-wide (branchId = null) expenses — only their own branches.
 */
function expenseBranchWhere(req: Request): Record<string, unknown> | undefined {
  const scope = branchScopeOf(req);
  if (!scope) return undefined;
  return scope.ids.length === 1 ? { branchId: scope.ids[0] } : { branchId: { in: scope.ids } };
}

function buildWhere(req: Request, organizationId: string | undefined, opts: { skipDates?: boolean } = {}) {
  const query = req.query as Record<string, unknown>;
  const where: Record<string, unknown> = { organizationId, deletedAt: null };
  const and: Record<string, unknown>[] = [];
  const branch = expenseBranchWhere(req);
  if (branch) and.push(branch);
  else if (query.general === '1') and.push({ branchId: null });
  if (!canSeeSalary(req)) {
    and.push({ payeeType: { notIn: SALARY_PAYEES }, category: { isSalary: false } });
  }
  if (typeof query.categoryId === 'string' && query.categoryId) where.categoryId = query.categoryId;
  if (typeof query.method === 'string' && query.method) where.method = query.method;
  if (typeof query.payeeType === 'string' && (PAYEE_TYPES as readonly string[]).includes(query.payeeType)) where.payeeType = query.payeeType;
  if (typeof query.teacherId === 'string' && query.teacherId) where.teacherId = query.teacherId;
  if (!opts.skipDates && (query.from || query.to)) {
    where.paidAt = {
      ...(query.from ? { gte: parseDate(query.from) } : {}),
      ...(query.to ? { lte: parseDate(query.to) } : {}),
    };
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const q = query.q.trim();
    and.push({
      OR: [
        { description: { contains: q, mode: 'insensitive' } },
        { payeeName: { contains: q, mode: 'insensitive' } },
        { receiptNo: { contains: q, mode: 'insensitive' } },
        { note: { contains: q, mode: 'insensitive' } },
      ],
    });
  }
  if (and.length) where.AND = and;
  return where;
}

const expenseInclude = {
  category: { select: { id: true, name: true, color: true, isSalary: true } },
  branch: { select: { id: true, name: true } },
  teacher: { select: { id: true, fullName: true } },
  payeeUser: { select: { id: true, fullName: true } },
  createdBy: { select: { id: true, fullName: true } },
} as const;

type ExpenseRow = { amount: unknown; createdById: string; createdAt: Date };
function view<T extends ExpenseRow>(e: T, req: Request) {
  const ctx = req.user!;
  const canEdit =
    hasPermission(ctx, 'expenses.manage') ||
    (hasPermission(ctx, 'expenses.write') && e.createdById === ctx.id && Date.now() - e.createdAt.getTime() < OWN_EDIT_WINDOW_MS);
  return { ...e, amount: Number(e.amount), canEdit, canDelete: hasPermission(ctx, 'expenses.manage') };
}

const baseSchema = z.object({
  categoryId: z.string().cuid(),
  amount: z.coerce.number().positive('Amount must be positive').max(10_000_000_000),
  method: z.nativeEnum(PaymentMethod).default(PaymentMethod.CASH),
  paidAt: z.string().datetime().optional(),
  description: z.string().trim().min(2, 'Describe what the money was spent on').max(500),
  payeeType: z.enum(PAYEE_TYPES).default('VENDOR'),
  payeeName: z.string().trim().max(160).optional().nullable(),
  teacherId: z.string().cuid().optional().nullable(),
  payeeUserId: z.string().cuid().optional().nullable(),
  /** null = whole center (Super admin only). Omitted = the branch picked in the top bar. */
  branchId: z.string().cuid().optional().nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
  /** Salary categories only: the payout is an advance (avans). */
  isAdvance: z.boolean().optional(),
});
const updateSchema = baseSchema.partial();

/** Validates references and returns the normalized payee / branch fields. */
async function resolveRefs(
  req: Request,
  organizationId: string,
  input: z.infer<typeof updateSchema>,
  current?: { categoryId: string; payeeType: PayeeType; payeeName: string; teacherId: string | null; payeeUserId: string | null; branchId: string | null }
) {
  const salaryOk = canSeeSalary(req);
  const categoryId = input.categoryId ?? current?.categoryId;
  if (!categoryId) throw new BadRequestError('Category is required');
  const category = await prisma.expenseCategory.findFirst({ where: { id: categoryId, organizationId, deletedAt: null } });
  if (!category) throw new NotFoundError('Expense category not found');
  if (input.categoryId && !category.isActive) throw new BadRequestError('This category is archived');

  const payeeType: PayeeType = input.payeeType ?? current?.payeeType ?? 'VENDOR';
  if ((category.isSalary || SALARY_PAYEES.includes(payeeType)) && !salaryOk) {
    throw new ForbiddenError('Only the Super admin can record salaries');
  }

  let payeeName = input.payeeName === undefined ? current?.payeeName ?? '' : input.payeeName ?? '';
  let teacherId: string | null = null;
  let payeeUserId: string | null = null;
  if (payeeType === 'TEACHER') {
    teacherId = input.teacherId === undefined ? current?.teacherId ?? null : input.teacherId ?? null;
    if (!teacherId) throw new BadRequestError('Choose a teacher');
    const teacher = await prisma.teacher.findFirst({ where: { id: teacherId, organizationId, deletedAt: null }, select: { fullName: true } });
    if (!teacher) throw new NotFoundError('Teacher not found');
    payeeName = teacher.fullName;
  } else if (payeeType === 'STAFF') {
    payeeUserId = input.payeeUserId === undefined ? current?.payeeUserId ?? null : input.payeeUserId ?? null;
    if (!payeeUserId) throw new BadRequestError('Choose a staff member');
    const user = await prisma.user.findFirst({
      where: { id: payeeUserId, organizationId, deletedAt: null, role: { notIn: ['STUDENT', 'GUEST'] } },
      select: { fullName: true },
    });
    if (!user) throw new NotFoundError('User not found');
    payeeName = user.fullName;
  }
  payeeName = payeeName.trim();
  if (!payeeName) throw new BadRequestError('Who received the money?');

  // Branch: explicit value > top-bar pick > the user's only branch. Restricted staff must pick one of theirs.
  let branchId: string | null;
  if (input.branchId !== undefined) branchId = input.branchId || null;
  else if (current) branchId = current.branchId;
  else branchId = branchForCreate(req, undefined);
  const allowed = req.user!.branchIds ?? null;
  if (allowed && !branchId) {
    if (allowed.length === 1) branchId = allowed[0];
    else throw new BadRequestError('Choose a branch');
  }
  await assertBranch(organizationId, branchId, req);

  // only a salary can be paid in advance
  const isAdvance = category.isSalary ? input.isAdvance : false;

  return { categoryId, payeeType, payeeName, teacherId, payeeUserId, branchId, isAdvance };
}

/**
 * Next expense receipt number for the organization: CH-<year>-<6 digits>, counting
 * every expense of that year (deleted ones too, so a number is never reused).
 * The advisory lock serialises concurrent creates within the transaction.
 */
async function nextReceiptNo(tx: Prisma.TransactionClient, organizationId: string): Promise<string> {
  const prefix = `CH-${new Date().getFullYear()}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`expense-receipt:${organizationId}`}))`;
  const last = await tx.expense.findFirst({
    where: { organizationId, receiptNo: { startsWith: prefix } },
    orderBy: { receiptNo: 'desc' },
    select: { receiptNo: true },
  });
  const n = last?.receiptNo ? Number(last.receiptNo.slice(prefix.length)) || 0 : 0;
  return `${prefix}${String(n + 1).padStart(6, '0')}`;
}

// ─────────────────────────────── Expenses ───────────────────────────────
// GET /api/expenses
expensesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = buildWhere(req, orgId);
    const [total, rows, sum] = await Promise.all([
      prisma.expense.count({ where }),
      prisma.expense.findMany({ where, include: expenseInclude, orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }], skip, take }),
      prisma.expense.aggregate({ where, _sum: { amount: true } }),
    ]);
    ok(res, rows.map((e) => view(e, req)), {
      meta: { ...toMeta(total, page, limit), totalAmount: Number(sum._sum.amount ?? 0) } as never,
    });
  })
);

// GET /api/expenses/summary?from&to — totals by category / branch / payee, 6-month trend, income & profit.
expensesRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const now = new Date();
    const from = req.query.from ? parseDate(req.query.from) : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = req.query.to ? parseDate(req.query.to) : now;
    const where = { ...buildWhere(req, orgId, { skipDates: true }), paidAt: { gte: from, lte: to } };

    const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } }) : null;
    const timeZone = org?.timezone || 'Asia/Tashkent';
    const monthKey = (d: Date) => {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(d);
      return `${parts.find((p) => p.type === 'year')!.value}-${parts.find((p) => p.type === 'month')!.value}`;
    };
    const trendStart = new Date(to.getFullYear(), to.getMonth() - 5, 1);

    const [agg, byCat, byBranch, byPayee, trendRows] = await Promise.all([
      prisma.expense.aggregate({ where, _sum: { amount: true }, _count: true }),
      prisma.expense.groupBy({ by: ['categoryId'], where, _sum: { amount: true }, _count: true }),
      prisma.expense.groupBy({ by: ['branchId'], where, _sum: { amount: true }, _count: true }),
      prisma.expense.groupBy({
        by: ['payeeName', 'payeeType'],
        where,
        _sum: { amount: true },
        _count: true,
        orderBy: { _sum: { amount: 'desc' } },
        take: 8,
      }),
      prisma.expense.findMany({
        where: { ...buildWhere(req, orgId, { skipDates: true }), paidAt: { gte: trendStart, lte: to } },
        select: { amount: true, paidAt: true },
      }),
    ]);

    const [categories, branches] = await Promise.all([
      prisma.expenseCategory.findMany({ where: { id: { in: byCat.map((c) => c.categoryId) } }, select: { id: true, name: true, color: true } }),
      prisma.branch.findMany({
        where: { id: { in: byBranch.map((b) => b.branchId).filter((x): x is string => !!x) } },
        select: { id: true, name: true },
      }),
    ]);

    // Income for the same period and branch scope (only for people who may see payments).
    const canIncome = hasPermission(req.user!, 'payments.read');
    let income: number | null = null;
    const incomeByMonth = new Map<string, number>();
    if (canIncome) {
      const scope = branchScopeOf(req);
      const studentScope = scope ? { student: { AND: [branchCondition({ ids: scope.ids, includeUnassigned: false })] } } : {};
      const payWhere = { organizationId: orgId, deletedAt: null, ...studentScope };
      const [payAgg, payRows] = await Promise.all([
        prisma.payment.aggregate({ where: { ...payWhere, paidAt: { gte: from, lte: to } }, _sum: { amount: true } }),
        prisma.payment.findMany({ where: { ...payWhere, paidAt: { gte: trendStart, lte: to } }, select: { amount: true, paidAt: true } }),
      ]);
      income = Number(payAgg._sum.amount ?? 0);
      for (const p of payRows) {
        const k = monthKey(p.paidAt);
        incomeByMonth.set(k, (incomeByMonth.get(k) ?? 0) + Number(p.amount));
      }
    }

    const expenseByMonth = new Map<string, number>();
    for (const e of trendRows) {
      const k = monthKey(e.paidAt);
      expenseByMonth.set(k, (expenseByMonth.get(k) ?? 0) + Number(e.amount));
    }
    const months: { month: string; expenses: number; income: number | null }[] = [];
    for (let i = 5; i >= 0; i--) {
      const k = monthKey(new Date(to.getFullYear(), to.getMonth() - i, 15));
      months.push({ month: k, expenses: expenseByMonth.get(k) ?? 0, income: canIncome ? incomeByMonth.get(k) ?? 0 : null });
    }

    const total = Number(agg._sum.amount ?? 0);
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const branchMap = new Map(branches.map((b) => [b.id, b.name]));
    ok(res, {
      from,
      to,
      total,
      count: agg._count,
      income,
      profit: income === null ? null : income - total,
      byCategory: byCat
        .map((c) => ({
          categoryId: c.categoryId,
          name: catMap.get(c.categoryId)?.name ?? '—',
          color: catMap.get(c.categoryId)?.color ?? null,
          amount: Number(c._sum.amount ?? 0),
          count: c._count,
        }))
        .sort((a, b) => b.amount - a.amount),
      byBranch: byBranch
        .map((b) => ({ branchId: b.branchId, name: b.branchId ? branchMap.get(b.branchId) ?? '—' : null, amount: Number(b._sum.amount ?? 0), count: b._count }))
        .sort((a, b) => b.amount - a.amount),
      topPayees: byPayee.map((p) => ({ name: p.payeeName, type: p.payeeType, amount: Number(p._sum.amount ?? 0), count: p._count })),
      byMonth: months,
    });
  })
);

// GET /api/expenses/dynamics?unit=day|week|month — spending per bucket, split by category.
const BUCKETS = { day: 30, week: 12, month: 12 } as const;
expensesRouter.get(
  '/dynamics',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const unit = req.query.unit === 'week' || req.query.unit === 'month' ? req.query.unit : 'day';
    const [today, tz] = await Promise.all([orgToday(orgId), orgTimezone(orgId)]);
    const y = today.getUTCFullYear();
    const m = today.getUTCMonth();
    const d = today.getUTCDate();
    const monday = d - ((today.getUTCDay() + 6) % 7);
    // local calendar date on which the bucket `back` steps ago begins (-1 = the next one)
    const startDay = (back: number) =>
      new Date(unit === 'month' ? Date.UTC(y, m - back, 1) : unit === 'week' ? Date.UTC(y, m, monday - back * 7) : Date.UTC(y, m, d - back));
    const count = BUCKETS[unit];
    // twice as many: the first half is the previous period, drawn for comparison
    const starts = Array.from({ length: count * 2 + 1 }, (_, i) => startDay(count * 2 - 1 - i));
    const edges = starts.map((day) => zonedInstant(day, '00:00', tz));

    const rows = await prisma.expense.findMany({
      where: { ...buildWhere(req, orgId, { skipDates: true }), paidAt: { gte: edges[0], lt: edges[count * 2] } },
      select: { amount: true, paidAt: true, categoryId: true },
    });

    const all = starts.slice(0, count * 2).map((day, i) => ({
      key: day.toISOString().slice(0, 10),
      from: edges[i],
      to: new Date(edges[i + 1].getTime() - 1),
      count: 0,
      amounts: {} as Record<string, number>,
    }));
    const totals = new Map<string, number>();
    for (const e of rows) {
      let i = count * 2 - 1;
      while (i > 0 && e.paidAt < edges[i]) i--;
      const amount = Number(e.amount);
      all[i].count += 1;
      all[i].amounts[e.categoryId] = (all[i].amounts[e.categoryId] ?? 0) + amount;
      if (i >= count) totals.set(e.categoryId, (totals.get(e.categoryId) ?? 0) + amount);
    }
    const buckets = all.slice(count).map((b, i) => ({ ...b, previous: all[i].amounts }));
    const categories = await prisma.expenseCategory.findMany({
      where: { id: { in: [...totals.keys()] } },
      select: { id: true, name: true, color: true },
    });
    ok(res, {
      unit,
      buckets,
      categories: categories
        .map((cat) => ({ categoryId: cat.id, name: cat.name, color: cat.color, amount: totals.get(cat.id) ?? 0 }))
        .sort((a, b) => b.amount - a.amount),
    });
  })
);

// GET /api/expenses/export
expensesRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const rows = await prisma.expense.findMany({
      where: buildWhere(req, orgId),
      include: expenseInclude,
      orderBy: { paidAt: 'desc' },
      take: 10000,
    });
    sendCsv(
      res,
      'expenses',
      ['Date', 'Category', 'Description', 'Payee', 'Payee type', 'Branch', 'Method', 'Amount', 'Receipt No', 'Note', 'Entered by'],
      rows.map((e) => [
        e.paidAt.toISOString(), e.category.name, e.description, e.payeeName, e.payeeType, e.branch?.name ?? '',
        e.method, Number(e.amount), e.receiptNo, e.note, e.createdBy.fullName,
      ])
    );
  })
);

// GET /api/expenses/:id
expensesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const expense = await prisma.expense.findFirst({ where: { ...buildWhere(req, orgId, { skipDates: true }), id: req.params.id }, include: expenseInclude });
    if (!expense) throw new NotFoundError('Expense not found');
    ok(res, view(expense, req));
  })
);

// POST /api/expenses
expensesRouter.post(
  '/',
  requirePermission('expenses.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const input = baseSchema.parse(req.body);
    const refs = await resolveRefs(req, orgId, input);
    // Receipt number is generated here (CH-<year>-000001, per organization) — staff never type it.
    const expense = await prisma.$transaction(async (tx) => {
      const receiptNo = await nextReceiptNo(tx, orgId);
      return tx.expense.create({
      data: {
        organizationId: orgId,
        ...refs,
        amount: input.amount,
        method: input.method,
        paidAt: input.paidAt ? parseDate(input.paidAt) : new Date(),
        description: input.description,
        receiptNo,
        note: input.note || null,
        createdById: ctx.id,
      },
      include: expenseInclude,
      });
    });
    await logActivity(
      ctx,
      {
        action: 'expense.created',
        entityType: 'Expense',
        entityId: expense.id,
        meta: { amount: input.amount, category: expense.category.name, payee: refs.payeeName, branchId: refs.branchId },
      },
      req.ip ?? undefined
    );
    created(res, view(expense, req), 'Expense recorded');
  })
);

// PATCH /api/expenses/:id — expenses.manage, or the author within 24 hours.
expensesRouter.patch(
  '/:id',
  requirePermission('expenses.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const existing = await prisma.expense.findFirst({ where: { ...buildWhere(req, orgId, { skipDates: true }), id: req.params.id } });
    if (!existing) throw new NotFoundError('Expense not found');
    if (!view(existing, req).canEdit) throw new ForbiddenError('Only the Super admin can change this expense');

    const input = updateSchema.parse(req.body);
    const refs = await resolveRefs(req, orgId, input, {
      categoryId: existing.categoryId,
      payeeType: existing.payeeType,
      payeeName: existing.payeeName,
      teacherId: existing.teacherId,
      payeeUserId: existing.payeeUserId,
      branchId: existing.branchId,
    });
    const expense = await prisma.expense.update({
      where: { id: existing.id },
      data: {
        ...refs,
        amount: input.amount,
        method: input.method,
        paidAt: input.paidAt ? parseDate(input.paidAt) : undefined,
        description: input.description,
        note: input.note === undefined ? undefined : input.note || null,
      },
      include: expenseInclude,
    });
    await logActivity(
      ctx,
      {
        action: 'expense.updated',
        entityType: 'Expense',
        entityId: expense.id,
        meta: { amountBefore: Number(existing.amount), amountAfter: Number(expense.amount), payee: expense.payeeName },
      },
      req.ip ?? undefined
    );
    ok(res, view(expense, req), { message: 'Expense updated' });
  })
);

// DELETE /api/expenses/:id (soft)
expensesRouter.delete(
  '/:id',
  requirePermission('expenses.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const existing = await prisma.expense.findFirst({ where: { ...buildWhere(req, orgId, { skipDates: true }), id: req.params.id } });
    if (!existing) throw new NotFoundError('Expense not found');
    await prisma.expense.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
    await logActivity(
      ctx,
      { action: 'expense.deleted', entityType: 'Expense', entityId: existing.id, meta: { amount: Number(existing.amount), payee: existing.payeeName } },
      req.ip ?? undefined
    );
    ok(res, { deleted: true }, { message: 'Expense deleted' });
  })
);

// ─────────────────────────────── Categories ───────────────────────────────

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
  isSalary: z.boolean().optional(),
  isActive: z.boolean().optional(),
  position: z.coerce.number().int().min(0).max(1000).optional(),
});

/** First use: the organization gets a sensible starter list (only if it never had categories). */
async function ensureDefaultCategories(organizationId: string) {
  if (await prisma.expenseCategory.count({ where: { organizationId } })) return;
  // two requests arriving together must not both create the list
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`expense-categories:${organizationId}`}))`;
    if (await tx.expenseCategory.count({ where: { organizationId } })) return;
    await tx.expenseCategory.createMany({
      data: DEFAULT_CATEGORIES.map((c, i) => ({ organizationId, name: c.name, color: c.color, isSalary: !!c.isSalary, position: i })),
    });
  });
}

expenseCategoriesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    if (orgId) await ensureDefaultCategories(orgId);
    const categories = await prisma.expenseCategory.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        ...(canSeeSalary(req) ? {} : { isSalary: false }),
        ...(req.query.all === '1' ? {} : { isActive: true }),
      },
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
    });
    ok(res, categories);
  })
);

expenseCategoriesRouter.post(
  '/',
  requirePermission('expenses.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const input = categorySchema.parse(req.body);
    const max = await prisma.expenseCategory.aggregate({ where: { organizationId: orgId }, _max: { position: true } });
    const category = await prisma.expenseCategory.create({
      data: {
        organizationId: orgId,
        name: input.name,
        color: input.color ?? null,
        isSalary: input.isSalary ?? false,
        isActive: input.isActive ?? true,
        position: input.position ?? (max._max.position ?? 0) + 1,
      },
    });
    await logActivity(ctx, { action: 'expense_category.created', entityType: 'ExpenseCategory', entityId: category.id, meta: { name: category.name } }, req.ip ?? undefined);
    created(res, category, 'Category created');
  })
);

expenseCategoriesRouter.patch(
  '/:id',
  requirePermission('expenses.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const existing = await prisma.expenseCategory.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!existing) throw new NotFoundError('Expense category not found');
    const input = categorySchema.partial().parse(req.body);
    const category = await prisma.expenseCategory.update({ where: { id: existing.id }, data: input });
    await logActivity(ctx, { action: 'expense_category.updated', entityType: 'ExpenseCategory', entityId: category.id, meta: input }, req.ip ?? undefined);
    ok(res, category, { message: 'Category updated' });
  })
);

expenseCategoriesRouter.delete(
  '/:id',
  requirePermission('expenses.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const existing = await prisma.expenseCategory.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!existing) throw new NotFoundError('Expense category not found');
    // Past expenses keep their category (soft delete); it just can't be chosen any more.
    await prisma.expenseCategory.update({ where: { id: existing.id }, data: { deletedAt: new Date(), isActive: false } });
    await logActivity(ctx, { action: 'expense_category.deleted', entityType: 'ExpenseCategory', entityId: existing.id, meta: { name: existing.name } }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Category deleted' });
  })
);
