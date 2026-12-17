import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { ForbiddenError, NotFoundError } from './errors';

/**
 * Branch (filial) scope of a request.
 *
 * - The web app sends the branch picked in the top bar as `X-Branch-Id`
 *   (`?branchId=` works too, e.g. for CSV links). Empty / "all" = no pick.
 * - Super admin (and staff without assigned branches, `req.user.branchIds === null`):
 *   a pick shows exactly that branch; no pick = everything.
 * - Staff assigned to branches: a pick must be one of theirs (else 403); no pick =
 *   their branches PLUS unassigned ("shared") records, so e.g. new Instagram/Telegram
 *   leads without a branch are not lost.
 */
export interface BranchScope {
  ids: string[];
  includeUnassigned: boolean;
}

function requestedBranch(req: Request): string | undefined {
  const fromQuery = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
  const id = (fromQuery ?? req.header('x-branch-id') ?? '').trim();
  return !id || id === 'all' ? undefined : id;
}

export function branchScopeOf(req: Request): BranchScope | undefined {
  const requested = requestedBranch(req);
  const allowed = req.user?.branchIds ?? null;
  if (!allowed) return requested ? { ids: [requested], includeUnassigned: false } : undefined;
  if (requested) {
    if (!allowed.includes(requested)) throw new ForbiddenError('You have no access to this branch');
    return { ids: [requested], includeUnassigned: false };
  }
  return { ids: allowed, includeUnassigned: true };
}

/** Prisma condition on a model's own `branchId` column. */
export function branchCondition(scope: BranchScope): Record<string, unknown> {
  const byId = scope.ids.length === 1 ? { branchId: scope.ids[0] } : { branchId: { in: scope.ids } };
  return scope.includeUnassigned ? { OR: [byId, { branchId: null }] } : byId;
}

/** `{ AND: [cond] }` for Student / Lead / Group / Room wheres (spread it in), or `{}`. */
export function branchAnd(req: Request): Record<string, unknown> {
  const scope = branchScopeOf(req);
  return scope ? { AND: [branchCondition(scope)] } : {};
}

/** Adds the branch condition to an existing where (keeps its AND list). */
export function addBranchFilter(where: Record<string, unknown>, req: Request): void {
  const scope = branchScopeOf(req);
  if (!scope) return;
  where.AND = [...((where.AND as unknown[]) ?? []), branchCondition(scope)];
}

/** Filter through a relation, e.g. Payment → student, Lesson → group. */
export function branchVia(req: Request, relation: 'student' | 'group'): Record<string, unknown> {
  const scope = branchScopeOf(req);
  return scope ? { [relation]: { AND: [branchCondition(scope)] } } : {};
}

/** Raw-SQL condition on a `"branchId"` column (with leading AND), or empty. */
export function branchSql(scope: BranchScope | undefined, column = Prisma.raw('"branchId"')): Prisma.Sql {
  if (!scope) return Prisma.empty;
  const byId = Prisma.sql`${column} IN (${Prisma.join(scope.ids)})`;
  return scope.includeUnassigned ? Prisma.sql` AND (${byId} OR ${column} IS NULL)` : Prisma.sql` AND ${byId}`;
}

/** Single records: a branch-restricted user can't open another branch's record. */
export function assertBranchAccess(req: Request, recordBranchId: string | null | undefined): void {
  const allowed = req.user?.branchIds ?? null;
  if (!allowed || !recordBranchId) return;
  if (!allowed.includes(recordBranchId)) throw new NotFoundError('Record not found');
}

/** The branch must exist in the organization (and not be deleted), and be one of the user's. */
export async function assertBranch(organizationId: string, branchId: string | null | undefined, req?: Request): Promise<void> {
  if (!branchId) return;
  const allowed = req?.user?.branchIds ?? null;
  if (allowed && !allowed.includes(branchId)) throw new ForbiddenError('You have no access to this branch');
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!branch) throw new NotFoundError('Branch not found');
}

/**
 * branchId for a new record: the explicit value from the form, otherwise the
 * branch selected in the top bar, otherwise the user's only branch.
 */
export function branchForCreate(req: Request, explicit: string | null | undefined): string | null {
  if (explicit !== undefined && explicit !== null && explicit !== '') return explicit;
  const requested = requestedBranch(req);
  if (requested) return requested;
  const allowed = req.user?.branchIds ?? null;
  if (allowed && allowed.length === 1) return allowed[0];
  return null;
}

/** Back-compat helper: the single branch picked in the top bar (no restriction logic). */
export function branchIdFrom(req: Request): string | undefined {
  return requestedBranch(req);
}
