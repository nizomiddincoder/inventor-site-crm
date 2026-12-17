import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { hasPermission } from '../types';
import { NotFoundError } from './errors';

/**
 * Operators (no `leads.all`) work with their own leads: the ones assigned to
 * them plus new, not yet assigned ones (2026-12-17 agreement). Admins and the
 * Rahbar see every lead of their branches.
 *
 * Returns a Prisma `Lead` condition to AND into a where, or null for "no limit".
 */
export function ownLeadsCondition(req: Request): Record<string, unknown> | null {
  const user = req.user;
  if (!user || hasPermission(user, 'leads.all')) return null;
  return { OR: [{ assignedToId: user.id }, { assignedToId: null }] };
}

/** Same rule for one lead. A lead of someone else answers 404 (its existence is not revealed). */
export function assertOwnLead(req: Request, lead: { assignedToId: string | null }): void {
  const user = req.user;
  if (!user || hasPermission(user, 'leads.all')) return;
  if (lead.assignedToId && lead.assignedToId !== user.id) throw new NotFoundError('Lead not found');
}

/** AND list for a Lead where: the branch condition (`branchAnd(req)`) plus the own-leads rule. */
export function leadAndList(req: Request, branch: Record<string, unknown>): Prisma.LeadWhereInput[] {
  const own = ownLeadsCondition(req);
  return [...(((branch.AND as Prisma.LeadWhereInput[] | undefined) ?? [])), ...(own ? [own as Prisma.LeadWhereInput] : [])];
}

/** `{ AND: [cond] }` to spread into a Lead where, or `{}`. */
export function ownLeadsAnd(req: Request): Record<string, unknown> {
  const cond = ownLeadsCondition(req);
  return cond ? { AND: [cond] } : {};
}
