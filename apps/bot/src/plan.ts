import { env } from './config';
import { prisma } from './db';

/**
 * Tariff gate for the bot (mirrors apps/api/src/lib/plan.ts + org-access.ts):
 * the bot works only while the centre has access (demo / paid period running)
 * and its tariff includes `telegram_bot`. Broadcasts and paid channels also
 * need `broadcasts`. No tariff (old / self-hosted centre) = everything.
 * TARIFFS_ENABLED=false (default, same as the API): only a suspended centre is blocked.
 */
const CACHE_MS = 60_000;
interface PlanState {
  at: number;
  features: string[] | null;
  blocked: boolean;
}
const cache = new Map<string, PlanState>();

async function load(orgId: string): Promise<PlanState> {
  const hit = cache.get(orgId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      planStatus: true,
      trialEndsAt: true,
      subscriptionEndsAt: true,
      deletedAt: true,
      tariff: { select: { features: true } },
    },
  });
  const now = Date.now();
  let state: PlanState;
  if (!org || org.deletedAt || org.planStatus === 'SUSPENDED') {
    state = { at: now, features: null, blocked: true };
  } else if (!env.TARIFFS_ENABLED) {
    state = { at: now, features: null, blocked: false };
  } else {
    const blocked =
      (org.planStatus === 'TRIAL' && Boolean(org.trialEndsAt && org.trialEndsAt.getTime() < now)) ||
      (org.planStatus === 'ACTIVE' && Boolean(org.subscriptionEndsAt && org.subscriptionEndsAt.getTime() < now));
    const features = !org.tariff || org.planStatus === 'TRIAL' ? null : org.tariff.features;
    state = { at: now, features, blocked };
  }
  cache.set(orgId, state);
  return state;
}

export async function botFeature(orgId: string, feature: 'telegram_bot' | 'broadcasts' = 'telegram_bot'): Promise<boolean> {
  const p = await load(orgId);
  if (p.blocked) return false;
  if (p.features === null) return true;
  if (!p.features.includes('telegram_bot')) return false;
  return feature === 'telegram_bot' || p.features.includes(feature);
}
