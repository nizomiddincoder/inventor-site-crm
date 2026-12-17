import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId, parseDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { assertBranch, branchForCreate, branchScopeOf } from '../../lib/branch';
import { hasPermission } from '../../types';
import { INCOME_SOURCES, PaymentMethod } from '@edu-crm/shared';

/**
 * Other income (boshqa kirimlar): money received that is not a student payment —
 * books, room rent, sponsorship, exam fees… Student payments stay in /payments.
 *
 *  - payments.read  — list; payments.write — record; payments.delete — remove (soft).
 *  - Branch-restricted staff see and record only their own branches (like expenses).
 */
export const incomesRouter = Router();
incomesRouter.use(requirePermission('payments.read'));

function incomeBranchWhere(req: Request): Record<string, unknown> | undefined {
  const scope = branchScopeOf(req);
  if (!scope) return undefined;
  return scope.ids.length === 1 ? { branchId: scope.ids[0] } : { branchId: { in: scope.ids } };
}

function buildWhere(req: Request, organizationId: string | undefined) {
  const query = req.query as Record<string, unknown>;
  const where: Record<string, unknown> = { organizationId, deletedAt: null, ...(incomeBranchWhere(req) ?? {}) };
  if (typeof query.source === 'string' && (INCOME_SOURCES as readonly string[]).includes(query.source)) where.source = query.source;
  if (query.from || query.to) {
    where.paidAt = {
      ...(query.from ? { gte: parseDate(query.from) } : {}),
      ...(query.to ? { lte: parseDate(query.to) } : {}),
    };
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const q = query.q.trim();
    where.OR = [
      { description: { contains: q, mode: 'insensitive' } },
      { payerName: { contains: q, mode: 'insensitive' } },
      { note: { contains: q, mode: 'insensitive' } },
    ];
  }
  return where;
}

const include = {
  branch: { select: { id: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
} as const;

const view = <T extends { amount: unknown }>(i: T, req: Request) => ({
  ...i,
  amount: Number(i.amount),
  canDelete: hasPermission(req.user!, 'payments.delete'),
});

const createSchema = z.object({
  source: z.enum(INCOME_SOURCES),
  amount: z.coerce.number().positive('Amount must be positive').max(10_000_000_000),
  method: z.nativeEnum(PaymentMethod).default(PaymentMethod.CASH),
  paidAt: z.string().datetime().optional(),
  description: z.string().trim().min(2, 'Describe what the money was received for').max(500),
  payerName: z.string().trim().max(160).optional().nullable(),
  /** Omitted = the branch picked in the top bar. */
  branchId: z.string().cuid().optional().nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
});

// GET /api/incomes
incomesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = buildWhere(req, orgId);
    const [total, rows, sum] = await Promise.all([
      prisma.income.count({ where }),
      prisma.income.findMany({ where, include, orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }], skip, take }),
      prisma.income.aggregate({ where, _sum: { amount: true } }),
    ]);
    ok(res, rows.map((i) => view(i, req)), {
      meta: { ...toMeta(total, page, limit), totalAmount: Number(sum._sum.amount ?? 0) } as never,
    });
  })
);

// POST /api/incomes
incomesRouter.post(
  '/',
  requirePermission('payments.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const input = createSchema.parse(req.body);

    let branchId = input.branchId !== undefined ? input.branchId || null : branchForCreate(req, undefined);
    const allowed = ctx.branchIds ?? null;
    if (allowed && !branchId) {
      if (allowed.length === 1) branchId = allowed[0];
      else throw new BadRequestError('Choose a branch');
    }
    await assertBranch(orgId, branchId, req);

    const income = await prisma.income.create({
      data: {
        organizationId: orgId,
        branchId,
        source: input.source,
        amount: input.amount,
        method: input.method,
        paidAt: input.paidAt ? parseDate(input.paidAt) : new Date(),
        description: input.description,
        payerName: input.payerName || null,
        note: input.note || null,
        createdById: ctx.id,
      },
      include,
    });
    await logActivity(
      ctx,
      { action: 'income.created', entityType: 'Income', entityId: income.id, meta: { amount: input.amount, source: input.source, branchId } },
      req.ip ?? undefined
    );
    created(res, view(income, req), 'Income recorded');
  })
);

// DELETE /api/incomes/:id (soft)
incomesRouter.delete(
  '/:id',
  requirePermission('payments.delete'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const existing = await prisma.income.findFirst({ where: { ...buildWhere(req, orgId), id: req.params.id } });
    if (!existing) throw new NotFoundError('Income not found');
    await prisma.income.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
    await logActivity(
      ctx,
      { action: 'income.deleted', entityType: 'Income', entityId: existing.id, meta: { amount: Number(existing.amount), source: existing.source } },
      req.ip ?? undefined
    );
    ok(res, { deleted: true }, { message: 'Income deleted' });
  })
);
