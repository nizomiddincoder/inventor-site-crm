import type { Metadata } from 'next';
import { SITE_CATEGORIES, categorySlug } from '@edu-crm/shared';
import { getBootstrap, getCourses, siteOrigin } from '@/lib/site/data';
import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata } from '@/lib/site/seo';
import { CourseFilter } from '@/components/public/client';
import { Container, CourseCard, JsonLd, PageHero, categoryLabel, tx } from '@/components/public/ui';

export const revalidate = 60;

type Props = { params: { lang: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  return pageMetadata({ boot: await getBootstrap(), lang, path: '/kurslar', title: t('course.listTitle'), description: t('course.listText') });
}

export default async function CoursesPage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const courses = (await getCourses()) ?? [];
  const categories = SITE_CATEGORIES.map((c) => ({
    slug: categorySlug(c),
    label: categoryLabel(c, lang) ?? c,
    count: courses.filter((x) => x.siteCategory === c).length,
  })).filter((c) => c.count > 0);

  return (
    <>
      <PageHero title={t('course.listTitle')} text={t('course.listText')} crumbs={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.courses') }]} />
      <Container className="py-10 sm:py-14">
        {categories.length > 1 ? <CourseFilter categories={categories} allLabel={t('course.all')} emptyText={t('course.none')} /> : null}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c, i) => (
            <div key={c.id} data-category={c.siteCategory ? categorySlug(c.siteCategory as (typeof SITE_CATEGORIES)[number]) : ''}>
              <CourseCard course={c} lang={lang} t={t} priority={i < 3} heading="h2" />
            </div>
          ))}
        </div>
      </Container>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          itemListElement: courses.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${siteOrigin()}${href(lang, `/kurslar/${c.slug}`)}`, name: tx(c, 'name', lang) })),
        }}
      />
    </>
  );
}
