import type { Metadata } from 'next';
import Link from 'next/link';
import { getBootstrap, getPosts } from '@/lib/site/data';
import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata } from '@/lib/site/seo';
import { Container, PageHero, PostCard } from '@/components/public/ui';

// ?sahifa=N pagination → rendered per request; the API data itself is still cached 60 s (fetch cache)
export const dynamic = 'force-dynamic';

type Props = { params: { lang: string }; searchParams: { sahifa?: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  return pageMetadata({ boot: await getBootstrap(), lang, path: '/yangiliklar', title: getT(lang)('news.listTitle') });
}

export default async function NewsPage({ params, searchParams }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const page = Math.max(1, Number(searchParams.sahifa) || 1);
  const data = (await getPosts(page)) ?? { items: [], page: 1, pages: 1 };
  const pageHref = (p: number) => `${href(lang, '/yangiliklar')}${p > 1 ? `?sahifa=${p}` : ''}`;
  return (
    <>
      <PageHero title={t('news.listTitle')} crumbs={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.news') }]} />
      <Container className="py-10 sm:py-14">
        {data.items.length === 0 ? (
          <p className="text-gray-500">{t('news.none')}</p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((p) => (
              <PostCard key={p.id} post={p} lang={lang} t={t} heading="h2" />
            ))}
          </div>
        )}
        {data.pages > 1 ? (
          <nav className="mt-10 flex items-center justify-center gap-3" aria-label="pagination">
            {data.page > 1 ? (
              <Link href={pageHref(data.page - 1)} rel="prev" className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium hover:border-gray-400">
                ← {t('news.prev')}
              </Link>
            ) : null}
            <span className="text-sm text-gray-500">
              {data.page} / {data.pages}
            </span>
            {data.page < data.pages ? (
              <Link href={pageHref(data.page + 1)} rel="next" className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium hover:border-gray-400">
                {t('news.next')} →
              </Link>
            ) : null}
          </nav>
        ) : null}
      </Container>
    </>
  );
}
