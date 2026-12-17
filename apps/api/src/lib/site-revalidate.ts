import crypto from 'node:crypto';
import { env } from '../config/env';
import { logger } from './logger';
import { prisma } from './prisma';

/**
 * Site pages are cached by Next.js (ISR, 60 s). After an edit in the CRM the API
 * tells the web server to drop the cache at once, so changes appear immediately;
 * if that call fails the 60 s revalidation still picks them up.
 *
 * Tags: `site` (everything of the site org), `course:<slug>`, `post:<slug>`.
 */
export function revalidateSecret(): string {
  return env.REVALIDATE_SECRET ?? crypto.createHash('sha256').update(`site-revalidate:${env.JWT_SECRET}`).digest('hex');
}

function webBase(): string | null {
  const raw = (env.WEB_INTERNAL_URL ?? '').trim();
  if (!raw) return null;
  return (/^https?:\/\//i.test(raw) ? raw : `http://${raw}`).replace(/\/+$/, '');
}

let siteOrgId: { id: string | null; at: number } | null = null;

/** Organization shown on the public site (SITE_ORG_SLUG), cached 5 min. */
export async function siteOrganizationId(): Promise<string | null> {
  if (!env.SITE_ORG_SLUG) return null;
  if (siteOrgId && Date.now() - siteOrgId.at < 5 * 60_000) return siteOrgId.id;
  const org = await prisma.organization.findUnique({ where: { slug: env.SITE_ORG_SLUG }, select: { id: true, deletedAt: true } });
  siteOrgId = { id: org && !org.deletedAt ? org.id : null, at: Date.now() };
  return siteOrgId.id;
}

/** Fire-and-forget: never throws, never delays the CRM response. */
export function revalidateSite(organizationId: string, tags: string[] = []): void {
  void (async () => {
    const base = webBase();
    if (!base) return;
    if ((await siteOrganizationId()) !== organizationId) return; // not the org the site shows
    try {
      const res = await fetch(`${base}/api/site-revalidate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-revalidate-secret': revalidateSecret() },
        body: JSON.stringify({ tags: ['site', ...tags] }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) logger.warn({ status: res.status }, 'site revalidate failed');
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'site revalidate unreachable (pages refresh within 60 s)');
    }
  })();
}
