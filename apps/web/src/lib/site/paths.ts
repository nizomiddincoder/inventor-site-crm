/**
 * URL rules shared by the middleware (edge runtime — no Node imports here) and the site pages.
 *
 *   inventor.uz/                 → website, Uzbek (Latin)       internal: /s/uz
 *   inventor.uz/uz-cyrl/kurslar  → website, Uzbek (Cyrillic)    internal: /s/uz-cyrl/kurslar
 *   inventor.uz/ru/kurslar/x     → website, Russian             internal: /s/ru/kurslar/x
 *   /login, /dashboard, …        → CRM (app/(crm)), untouched
 *
 * With CRM_PUBLIC_URL and SITE_URL on different hosts, each host only serves its own
 * part and redirects the other; on one host (or a *.railway.app address) both live side by side.
 */

/** First path segments of the CRM (folders of app/(crm) and app/(crm)/(app)). */
export const CRM_PREFIXES = [
  'login',
  'register',
  'forgot-password',
  'tg',
  'me',
  'guest',
  'dashboard',
  'leads',
  'chat',
  'my-stats',
  'inbox',
  'ai-training',
  'teachers',
  'courses',
  'groups',
  'students',
  'schedule',
  'lessons',
  'course-plans',
  'attendance',
  'quizzes',
  'coins',
  'channels',
  'payments',
  'debts',
  'expenses',
  'reports',
  'platform',
  'billing',
  'notifications',
  'settings',
  'site',
  'feedback',
  'marketing',
] as const;

const CRM_SET = new Set<string>(CRM_PREFIXES);

export function isCrmPath(pathname: string): boolean {
  const first = pathname.split('/')[1] ?? '';
  return CRM_SET.has(first);
}

export function hostOf(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export type PublicLang = 'uz' | 'uz-cyrl' | 'ru';

/** Splits "/ru/kurslar" → { lang: 'ru', rest: '/kurslar' }. */
export function splitLang(pathname: string): { lang: PublicLang; rest: string } {
  const m = pathname.match(/^\/(ru|uz-cyrl)(\/.*)?$/);
  if (m) return { lang: m[1] as PublicLang, rest: m[2] || '/' };
  return { lang: 'uz', rest: pathname || '/' };
}

/**
 * Does this (language-less) path name one of the site's pages? Anything else gets the 404 page.
 * Slugs are checked for shape only; a missing course/mentor/post is handled by its page.
 */
export function isSitePath(rest: string): boolean {
  return (
    rest === '/' ||
    /^\/(kurslar|mentorlar|yangiliklar|biz-haqimizda|kontaktlar)$/.test(rest) ||
    /^\/(kurslar|mentorlar)\/[A-Za-z0-9-]{1,80}$/.test(rest) ||
    /^\/yangiliklar\/[A-Za-z0-9-]{1,120}$/.test(rest) ||
    /^\/sorovnoma\/[A-Za-z0-9_-]{20,64}$/.test(rest)
  );
}

/** Public URL of a site page in a language: href('ru', '/kurslar') → '/ru/kurslar'. */
export function href(lang: PublicLang, path = '/'): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  if (lang === 'uz') return p;
  return p === '/' ? `/${lang}` : `/${lang}${p}`;
}

export function isPublicLang(v: string): v is PublicLang {
  return v === 'uz' || v === 'uz-cyrl' || v === 'ru';
}
