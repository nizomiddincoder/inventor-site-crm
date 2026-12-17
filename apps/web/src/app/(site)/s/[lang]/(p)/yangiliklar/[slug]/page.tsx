import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { absUrl, getBootstrap, getPost, siteOrigin } from '@/lib/site/data';
import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata, siteName } from '@/lib/site/seo';
import { Breadcrumbs, Container, JsonLd, PostCard, RichText, Section, SiteImage, formatDateLong, tx } from '@/components/public/ui';

export const revalidate = 60;

/** Rendered on first visit, then cached (ISR); refreshed by the CRM through revalidateTag. */
export function generateStaticParams() {
  return [];
}

type Props = { params: { lang: string; slug: string } };

async function load(slug: string, lang: PublicLang) {
  // a removed/unknown item is not a dead end: the visitor lands on the list
  if (!/^[a-z0-9-]{1,120}$/i.test(slug)) redirect(href(lang, '/yangiliklar'));
  const p = await getPost(slug.toLowerCase());
  if (!p) redirect(href(lang, '/yangiliklar'));
  return p;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  const p = await load(params.slug, params.lang as PublicLang);
  return pageMetadata({
    boot: await getBootstrap(),
    lang,
    path: `/yangiliklar/${p.slug}`,
    title: tx(p, 'seoTitle', lang) ?? tx(p, 'title', lang),
    description: tx(p, 'seoDescription', lang) ?? tx(p, 'excerpt', lang) ?? tx(p, 'body', lang)?.slice(0, 200),
    image: p.images[0],
    type: 'article',
  });
}

/** YouTube link → embed address (other links are shown as a plain link). */
function youtubeEmbed(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
}

export default async function PostPage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const [p, boot] = await Promise.all([load(params.slug, params.lang as PublicLang), getBootstrap()]);
  const title = tx(p, 'title', lang) ?? p.title;
  const yt = youtubeEmbed(p.videoUrl);
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'NewsArticle',
          headline: title,
          datePublished: p.publishedAt ?? undefined,
          dateModified: p.updatedAt,
          image: p.images.map((i) => absUrl(i)),
          mainEntityOfPage: `${siteOrigin()}${href(lang, `/yangiliklar/${p.slug}`)}`,
          publisher: boot ? { '@type': 'Organization', name: siteName(boot, lang), logo: absUrl(boot.organization.logoUrl) } : undefined,
        }}
      />
      <article>
        <Container className="max-w-3xl py-10 sm:py-14">
          <Breadcrumbs items={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.news'), href: href(lang, '/yangiliklar') }, { label: title }]} />
          <p className="text-sm text-gray-500">{formatDateLong(p.publishedAt, lang)}</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-gray-900 sm:text-4xl">{title}</h1>
          {p.images[0] ? (
            <div className="relative mt-8 aspect-[16/9] overflow-hidden rounded-2xl bg-gray-100">
              <SiteImage src={p.images[0]} alt={title} sizes="(max-width: 768px) 100vw, 768px" className="object-cover" priority />
            </div>
          ) : null}
          <RichText text={tx(p, 'body', lang)} className="mt-8 text-lg text-gray-800" />
          {yt ? (
            <div className="relative mt-8 aspect-video overflow-hidden rounded-2xl">
              <iframe src={yt} title={title} className="absolute inset-0 h-full w-full" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
            </div>
          ) : p.videoUrl ? (
            <p className="mt-6">
              <a href={p.videoUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[color:var(--sp)] underline">
                Video
              </a>
            </p>
          ) : null}
          {p.images.length > 1 ? (
            <div className="mt-8 grid grid-cols-2 gap-3">
              {p.images.slice(1).map((img) => (
                <div key={img} className="relative aspect-[4/3] overflow-hidden rounded-xl bg-gray-100">
                  <SiteImage src={img} alt={title} sizes="(max-width: 768px) 50vw, 384px" className="object-cover" />
                </div>
              ))}
            </div>
          ) : null}
        </Container>
      </article>
      {p.more.length ? (
        <Section title={t('news.more')} className="bg-gray-50">
          <div className="grid gap-5 md:grid-cols-3">
            {p.more.map((x) => (
              <PostCard key={x.id} post={x} lang={lang} t={t} />
            ))}
          </div>
        </Section>
      ) : null}
    </>
  );
}
