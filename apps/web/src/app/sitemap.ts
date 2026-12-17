import type { MetadataRoute } from 'next';
import { getSitemap, siteOrigin } from '@/lib/site/data';
import { href } from '@/lib/site/paths';

/** /sitemap.xml — every site page in all three languages (hreflang alternates). Built at request time. */
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const o = siteOrigin();
  const data = await getSitemap().catch(() => null);
  if (!data) return [];
  const entry = (path: string, lastModified?: string, priority = 0.6): MetadataRoute.Sitemap[number] => ({
    url: `${o}${href('uz', path)}`,
    lastModified: lastModified ? new Date(lastModified) : undefined,
    priority,
    alternates: {
      languages: {
        'uz-Latn': `${o}${href('uz', path)}`,
        'uz-Cyrl': `${o}${href('uz-cyrl', path)}`,
        ru: `${o}${href('ru', path)}`,
      },
    },
  });
  return [
    entry('/', undefined, 1),
    entry('/kurslar', undefined, 0.9),
    entry('/mentorlar', undefined, 0.6),
    entry('/yangiliklar', undefined, 0.5),
    entry('/biz-haqimizda', undefined, 0.5),
    entry('/kontaktlar', undefined, 0.6),
    ...data.courses.map((c) => entry(`/kurslar/${c.slug}`, c.updatedAt, 0.9)),
    ...data.mentors.map((m) => entry(`/mentorlar/${m.slug}`, m.updatedAt, 0.5)),
    ...data.posts.map((p) => entry(`/yangiliklar/${p.slug}`, p.updatedAt, 0.5)),
  ];
}
