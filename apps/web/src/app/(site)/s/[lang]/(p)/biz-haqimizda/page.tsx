import type { Metadata } from 'next';
import { getAbout, getBootstrap } from '@/lib/site/data';
import { getT, type DictKey } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata, siteName } from '@/lib/site/seo';
import { ButtonA, Container, PageHero, RichText, Section, SiteImage, tx } from '@/components/public/ui';

export const revalidate = 60;

type Props = { params: { lang: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  const boot = await getBootstrap();
  return pageMetadata({ boot, lang, path: '/biz-haqimizda', title: getT(lang)('about.title'), description: boot ? tx(boot.settings, 'aboutText', lang)?.slice(0, 200) : undefined });
}

export default async function AboutPage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const [boot, about] = await Promise.all([getBootstrap(), getAbout()]);
  if (!boot || !about) return null;
  const kinds = ['CLASSROOM', 'CERTIFICATE', 'EVENT'] as const;
  return (
    <>
      <PageHero title={t('about.title')} text={tx(boot.settings, 'tagline', lang)} crumbs={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.about') }]} />
      <Container className="grid gap-10 py-10 sm:py-14 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <h2 className="mb-4 text-2xl font-extrabold text-gray-900">{siteName(boot, lang)}</h2>
          <RichText text={tx(boot.settings, 'aboutText', lang)} className="text-lg text-gray-700" />
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonA href={href(lang, '/kurslar')}>{t('about.courses', { n: about.coursesCount })}</ButtonA>
            {about.mentorsCount ? (
              <ButtonA href={href(lang, '/mentorlar')} variant="outline">
                {t('about.mentors', { n: about.mentorsCount })}
              </ButtonA>
            ) : null}
          </div>
        </div>
        {about.stats.length ? (
          <dl className="grid h-fit grid-cols-2 gap-3">
            {about.stats.map((s, i) => (
              <div key={i} className="rounded-2xl bg-[color:var(--sp-soft)] p-5">
                <dd className="text-3xl font-extrabold text-[color:var(--sp)]">{s.value}</dd>
                <dt className="mt-1 text-sm text-gray-600">{tx(s, 'label', lang)}</dt>
              </div>
            ))}
          </dl>
        ) : null}
      </Container>
      {kinds.map((k) => {
        const items = about.gallery.filter((g) => g.kind === k);
        if (!items.length) return null;
        return (
          <Section key={k} title={t(`gallery.${k}` as DictKey)} className="bg-gray-50">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {items.map((g) => (
                <figure key={g.id}>
                  <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-gray-200">
                    <SiteImage src={g.imageUrl} alt={tx(g, 'caption', lang) ?? ''} sizes="(max-width: 768px) 50vw, 25vw" className="object-cover" />
                  </div>
                  {tx(g, 'caption', lang) ? <figcaption className="mt-2 text-sm text-gray-600">{tx(g, 'caption', lang)}</figcaption> : null}
                </figure>
              ))}
            </div>
          </Section>
        );
      })}
    </>
  );
}
