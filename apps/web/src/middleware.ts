import { NextResponse, type NextRequest } from 'next/server';
import { hostOf, isCrmPath, isSitePath, splitLang } from '@/lib/site/paths';

/**
 * Splits one Next.js app into the public website and the CRM (see lib/site/paths.ts).
 * Env is read at request time (self-hosted Next passes the runtime environment to middleware).
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // files (images, fonts…) pass through; old *.html pages are redirected below
  if (/\.[a-z0-9]{1,5}$/i.test(pathname) && !/\.html?$/i.test(pathname)) return NextResponse.next();

  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0]!.trim().split(':')[0]!.toLowerCase();
  const crmUrl = process.env.CRM_PUBLIC_URL?.replace(/\/+$/, '');
  const siteUrl = process.env.SITE_URL?.replace(/\/+$/, '');
  const crmHost = hostOf(crmUrl);
  const siteHost = hostOf(siteUrl);
  const split = Boolean(crmHost && siteHost && crmHost !== siteHost);
  const crm = isCrmPath(pathname);

  if (split && host === crmHost && !crm) {
    // the CRM domain has no website: its root opens the sign-in page
    if (pathname === '/') return NextResponse.redirect(new URL('/login', req.url));
    return NextResponse.redirect(`${siteUrl}${pathname}${search}`, 308);
  }
  if (split && host === siteHost && crm) {
    return NextResponse.redirect(`${crmUrl}${pathname}${search}`, 307);
  }
  if (crm) return NextResponse.next();

  // old static site: /Front_azapro.html → /kurslar/front-end (301)
  if (/\.html?$/i.test(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = '/legacy-redirect';
    url.search = `?path=${encodeURIComponent(pathname)}`;
    // after a rewrite the route handler still sees the original URL, so the old path also travels in a header
    const headers = new Headers(req.headers);
    headers.set('x-legacy-path', encodeURIComponent(pathname));
    return NextResponse.rewrite(url, { request: { headers } });
  }

  // canonical forms: no "/uz" prefix, no trailing slash
  if (/^\/uz(\/|$)/.test(pathname)) {
    return NextResponse.redirect(new URL(`${pathname.replace(/^\/uz/, '') || '/'}${search}`, req.url), 301);
  }
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return NextResponse.redirect(new URL(`${pathname.replace(/\/+$/, '')}${search}`, req.url), 301);
  }

  const { lang, rest } = splitLang(pathname);
  const url = req.nextUrl.clone();
  const headers = new Headers(req.headers);
  headers.set('x-site-lang', lang);
  // Unknown address → the site's 404 page with a real 404 status. (Next 14 renders notFound() as an
  // empty shell when the app has two root layouts, so the site never relies on it.)
  if (!isSitePath(rest)) {
    url.pathname = `/s/${lang}/topilmadi`;
    return NextResponse.rewrite(url, { request: { headers }, status: 404 });
  }
  url.pathname = `/s/${lang}${rest === '/' ? '' : rest}`;
  return NextResponse.rewrite(url, { request: { headers } });
}

export const config = {
  // API, uploads, health, Next internals and the metadata routes are never rewritten.
  matcher: ['/((?!_next/|api/|uploads/|health|legacy-redirect|sitemap.xml|robots.txt|icon.svg|favicon.ico).*)'],
};
