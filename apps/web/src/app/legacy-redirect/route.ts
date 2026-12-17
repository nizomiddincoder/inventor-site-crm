import { INVENTOR_LEGACY_PATHS } from '@edu-crm/shared';
import { apiBaseUrl } from '@/lib/api-proxy';

/**
 * Old static site (*.html) → new pages with a permanent 301, so search engines move
 * the rank over. The middleware rewrites every *.html request here.
 *   1. Course.legacyPaths in the CRM (editable: Sayt → Kurslar → SEO)
 *   2. the built-in list of the 15 old Inventor pages
 *   3. anything else → home page
 */
export const dynamic = 'force-dynamic';

function moved(to: string) {
  return new Response(null, { status: 301, headers: { Location: to, 'Cache-Control': 'public, max-age=3600' } });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const fromHeader = req.headers.get('x-legacy-path');
  let path = url.searchParams.get('path') ?? '';
  if (fromHeader) {
    try {
      path = decodeURIComponent(fromHeader);
    } catch {
      /* keep the query value */
    }
  } else if (!path && /\.html?$/i.test(url.pathname)) {
    path = url.pathname;
  }
  path = path.slice(0, 300);
  if (/^\/index\.html?$/i.test(path) || !path) return moved('/');
  try {
    const res = await fetch(`${apiBaseUrl()}/api/public/site/redirect?path=${encodeURIComponent(path)}`, { next: { revalidate: 300, tags: ['site'] } });
    if (res.ok) {
      const body = (await res.json()) as { data?: { to?: string | null } };
      const to = body.data?.to;
      if (to && /^\/kurslar\/[a-z0-9-]+$/.test(to)) return moved(to);
    }
  } catch {
    /* API down — fall back to the built-in list */
  }
  const key = Object.keys(INVENTOR_LEGACY_PATHS).find((k) => k.toLowerCase() === path.toLowerCase());
  if (key) return moved(`/kurslar/${INVENTOR_LEGACY_PATHS[key]}`);
  return moved('/');
}
