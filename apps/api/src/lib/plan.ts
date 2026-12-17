import type { NextFunction, Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import type { PlanFeature, PlanLimitKey } from '@edu-crm/shared';
import { env } from '../config/env';
import { prisma } from './prisma';
import { AppError } from './errors';

/**
 * What an organization's tariff allows.
 *  - no tariff (old / self-hosted centres)  → everything, no limits
 *  - TRIAL (7-day demo)                      → everything, no limits
 *  - otherwise                               → the tariff's features and limits
 */
export interface OrgPlan {
  tariffId: string | null;
  tariffCode: string | null;
  tariffName: string | null;
  /** null = every feature. */
  features: string[] | null;
  limits: Record<PlanLimitKey, number | null>;
}

const UNLIMITED: OrgPlan['limits'] = { students: null, branches: null, users: null };
const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; plan: OrgPlan }>();

export function invalidatePlan(organizationId?: string): void {
  if (organizationId) cache.delete(organizationId);
  else cache.clear();
}

/**
 * The centre the public site belongs to (SITE_ORG_SLUG) always has the website
 * feature, whatever its tariff says — the site would be unmanageable otherwise.
 */
export function withSiteFeature(features: string[], orgSlug: string | null | undefined): string[] {
  if (env.SITE_ORG_SLUG && orgSlug === env.SITE_ORG_SLUG && !features.includes('website')) return [...features, 'website'];
  return features;
}

export async function getOrgPlan(organizationId: string): Promise<OrgPlan> {
  if (!env.TARIFFS_ENABLED) {
    return { tariffId: null, tariffCode: null, tariffName: null, features: null, limits: UNLIMITED };
  }
  const hit = cache.get(organizationId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.plan;
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      slug: true,
      planStatus: true,
      tariff: { select: { id: true, code: true, name: true, features: true, maxStudents: true, maxBranches: true, maxUsers: true } },
    },
  });
  const t = org?.tariff;
  const plan: OrgPlan =
    !t || org?.planStatus === 'TRIAL'
      ? { tariffId: t?.id ?? null, tariffCode: t?.code ?? null, tariffName: t?.name ?? null, features: null, limits: UNLIMITED }
      : {
          tariffId: t.id,
          tariffCode: t.code,
          tariffName: t.name,
          features: withSiteFeature(t.features, org?.slug),
          limits: { students: t.maxStudents, branches: t.maxBranches, users: t.maxUsers },
        };
  cache.set(organizationId, { at: Date.now(), plan });
  return plan;
}

export function planHas(plan: OrgPlan, feature: PlanFeature): boolean {
  return plan.features === null || plan.features.includes(feature);
}

export async function assertFeature(organizationId: string | null | undefined, feature: PlanFeature): Promise<void> {
  if (!organizationId) return; // platform owner
  const plan = await getOrgPlan(organizationId);
  if (!planHas(plan, feature)) {
    throw new AppError('This feature is not available on your tariff', 403, undefined, 'PLAN_FEATURE');
  }
}

/** Route guard: the signed-in user's centre must have `feature` in its tariff. */
export function requireFeature(feature: PlanFeature) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    assertFeature(req.user?.organizationId, feature).then(() => next(), next);
  };
}

type Db = Prisma.TransactionClient | typeof prisma;

/** Current usage counted against the tariff limits. */
export async function planUsage(organizationId: string, db: Db = prisma): Promise<Record<PlanLimitKey, number>> {
  const [students, branches, users] = await Promise.all([
    db.student.count({ where: { organizationId, deletedAt: null, status: 'ACTIVE' } }),
    db.branch.count({ where: { organizationId, deletedAt: null } }),
    db.user.count({ where: { organizationId, deletedAt: null, status: 'ACTIVE', role: { notIn: ['STUDENT', 'GUEST'] } } }),
  ]);
  return { students, branches, users };
}

const LIMIT_MESSAGES: Record<PlanLimitKey, string> = {
  students: 'Student limit of your tariff has been reached. Upgrade your tariff in Billing.',
  branches: 'Branch limit of your tariff has been reached. Upgrade your tariff in Billing.',
  users: 'Staff account limit of your tariff has been reached. Upgrade your tariff in Billing.',
};

/** Throws if adding `adding` more items would exceed the tariff limit. */
export async function assertLimit(
  organizationId: string | null | undefined,
  key: PlanLimitKey,
  adding = 1,
  db: Db = prisma
): Promise<void> {
  if (!organizationId) return;
  const plan = await getOrgPlan(organizationId);
  const max = plan.limits[key];
  if (max === null || max === undefined) return;
  const usage = await planUsage(organizationId, db);
  if (usage[key] + adding > max) {
    throw new AppError(LIMIT_MESSAGES[key], 403, undefined, 'PLAN_LIMIT');
  }
}
