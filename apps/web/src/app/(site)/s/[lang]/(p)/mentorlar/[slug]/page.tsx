import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { absUrl, getBootstrap, getMentor, siteOrigin } from '@/lib/site/data';
import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata, siteName } from '@/lib/site/seo';
import { Breadcrumbs, Container, CourseCard, JsonLd, RichText, Section, SiteImage, tx } from '@/components/public/ui';

export const revalidate = 60;

/** Rendered on first visit, then cached (ISR); refreshed by the CRM through revalidateTag. */
export function generateStaticParams() {
  return [];
}

type Props = { params: { lang: string; slug: string } };

async function load(slug: string, lang: PublicLang) {
  // a removed/unknown item is not a dead end: the visitor lands on the list
  if (!/^[a-z0-9-]{1,80}$/i.test(slug)) redirect(href(lang, '/mentorlar'));
  const m = await getMentor(slug.toLowerCase());
  if (!m) redirect(href(lang, '/mentorlar'));
  return m;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  const m = await load(params.slug, params.lang as PublicLang);
  return pageMetadata({
    boot: await getBootstrap(),
    lang,
    path: `/mentorlar/${m.slug}`,
    title: tx(m, 'fullName', lang) ?? m.fullName,
    description: [tx(m, 'title', lang), tx(m, 'bio', lang)?.slice(0, 200)].filter(Boolean).join('. '),
    image: m.photoUrl,
  });
}

const SOCIAL_LABEL: Record<string, string> = { telegram: 'Telegram', instagram: 'Instagram', linkedin: 'LinkedIn', github: 'GitHub', website: 'Website' };

export default async function MentorPage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const [m, boot] = await Promise.all([load(params.slug, params.lang as PublicLang), getBootstrap()]);
  const name = tx(m, 'fullName', lang) ?? m.fullName;
  const socials = Object.entries(m.socials ?? {}).filter(([, v]) => /^https?:\/\//.test(v));
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Person',
          name,
          jobTitle: tx(m, 'title', lang) ?? undefined,
          image: absUrl(m.photoUrl),
          url: `${siteOrigin()}${href(lang, `/mentorlar/${m.slug}`)}`,
          worksFor: boot ? { '@type': 'EducationalOrganization', name: siteName(boot, lang) } : undefined,
          sameAs: socials.map(([, v]) => v),
        }}
      />
      <section className="border-b border-gray-100 bg-[color:var(--sp-soft)]">
        <Container className="grid gap-8 py-10 sm:py-14 md:grid-cols-[280px_1fr]">
          <div className="relative aspect-square w-full max-w-[280px] overflow-hidden rounded-3xl bg-gray-100">
            {m.photoUrl ? <SiteImage src={m.photoUrl} alt={name} sizes="280px" className="object-cover" priority /> : null}
          </div>
          <div>
            <Breadcrumbs items={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.mentors'), href: href(lang, '/mentorlar') }, { label: name }]} />
            <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 sm:text-4xl">{name}</h1>
            {tx(m, 'title', lang) ? <p className="mt-2 text-lg text-gray-700">{tx(m, 'title', lang)}</p> : null}
            {m.experienceYears ? <p className="mt-1 text-gray-500">{t('mentor.experience', { n: m.experienceYears })}</p> : null}
            <RichText text={tx(m, 'bio', lang)} className="mt-6 max-w-2xl text-gray-700" />
            {socials.length ? (
              <div className="mt-6 flex flex-wrap gap-2">
                {socials.map(([k, v]) => (
                  <a key={k} href={v} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:border-gray-400">
                    {SOCIAL_LABEL[k] ?? k}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </Container>
      </section>
      {m.courses.length ? (
        <Section title={t('mentor.courses')}>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {m.courses.map((c) => (
              <CourseCard key={c.id} course={c} lang={lang} t={t} />
            ))}
          </div>
        </Section>
      ) : null}
    </>
  );
}
