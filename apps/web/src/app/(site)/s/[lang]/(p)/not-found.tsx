'use client';

import { usePathname } from 'next/navigation';
import { splitLang } from '@/lib/site/paths';
import { NotFoundView } from '@/components/public/not-found-view';

/**
 * Fallback only: unknown addresses are sent to /topilmadi by the middleware (real 404 status,
 * server-rendered) and missing courses/mentors/posts redirect to their list. Client component so it
 * never reads request headers (that would make every cached page of the site dynamic).
 */
export default function SiteNotFound() {
  return <NotFoundView lang={splitLang(usePathname() ?? '/').lang} />;
}
