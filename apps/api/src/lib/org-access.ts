import { env } from '../config/env';
import { prisma } from './prisma';
import { AppError } from './errors';

/**
 * Subscription gate: an organization that is SUSPENDED, deleted, whose trial
 * has ended or whose paid period has run out cannot use the CRM. Super admins
 * (no organization) are never blocked, so they can always re-activate one.
 *
 * The centre's own Super admin (ORG_ADMIN) may still sign in while blocked, but
 * only to reach Billing and pay — see `billingOnly` in the auth middleware.
 */
export async function organizationBlockReason(organizationId: string | null, now = new Date()): Promise<string | null> {
  if (!organizationId) return null;
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { planStatus: true, trialEndsAt: true, subscriptionEndsAt: true, deletedAt: true },
  });
  if (!org || org.deletedAt) throw new AppError('Organization not found or deleted', 403);
  return blockReasonFor(org, now);
}

export function blockReasonFor(
  org: { planStatus: string; trialEndsAt: Date | null; subscriptionEndsAt: Date | null },
  now = new Date()
): string | null {
  if (org.planStatus === 'SUSPENDED') return 'Organization subscription is suspended. Contact support.';
  // Tariffs switched off: demo / paid periods do not expire (see TARIFFS_ENABLED).
  if (!env.TARIFFS_ENABLED) return null;
  if (org.planStatus === 'TRIAL' && org.trialEndsAt && org.trialEndsAt.getTime() < now.getTime()) {
    return 'Trial period has ended. Please activate a subscription.';
  }
  if (org.planStatus === 'ACTIVE' && org.subscriptionEndsAt && org.subscriptionEndsAt.getTime() < now.getTime()) {
    return 'Subscription has expired. Please renew it in Billing.';
  }
  return null;
}

export function accessBlockedError(reason: string, canPay: boolean): AppError {
  return new AppError(reason, 402, undefined, canPay ? 'BILLING_REQUIRED' : 'ACCESS_BLOCKED');
}

export async function assertOrganizationAccess(organizationId: string | null, now = new Date()): Promise<void> {
  const reason = await organizationBlockReason(organizationId, now);
  if (reason) throw accessBlockedError(reason, false);
}
