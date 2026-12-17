import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { siteOrigin } from '@/lib/site/data';
import { CRM_PREFIXES, hostOf } from '@/lib/site/paths';

/** /robots.txt — the CRM is never indexed; the website is, with its sitemap. */
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const h = headers();
  const host = (h.get('x-forwarded-host') ?? h.get('host') ?? '').split(':')[0]!.toLowerCase();
  const crmHost = hostOf(process.env.CRM_PUBLIC_URL);
  const siteHost = hostOf(process.env.SITE_URL);
  if (crmHost && crmHost !== siteHost && host === crmHost) {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/uploads/', '/sorovnoma/', '/ru/sorovnoma/', '/uz-cyrl/sorovnoma/', ...CRM_PREFIXES.map((p) => `/${p}`)] },
    sitemap: `${siteOrigin()}/sitemap.xml`,
    host: siteOrigin(),
  };
}
