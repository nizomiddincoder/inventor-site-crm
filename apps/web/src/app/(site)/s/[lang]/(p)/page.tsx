import type { Metadata } from 'next';
import { LeadForm } from '@/components/public/lead-form';
import Link from 'next/link';
import { MapPin, Phone, Send } from 'lucide-react';
import { absUrl, getBootstrap, getHome, siteOrigin } from '@/lib/site/data';
import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata, siteName } from '@/lib/site/seo';
import { telegramUrl } from '@/components/public/chrome';
import { ButtonA, Container, CourseCard, FaqList, JsonLd, MentorCard, PostCard, Section, SiteImage, TestimonialCard, telHref, tx } from '@/components/public/ui';

export const revalidate = 60;

type Props = { params: { lang: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  return pageMetadata({ boot: await getBootstrap(), lang, path: '/' });
}

export default async function HomePage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const [boot, home] = await Promise.all([getBootstrap(), getHome()]);
  if (!boot || !home) return null;
  const s = boot.settings;
  const name = siteName(boot, lang);
  const tg = telegramUrl(boot);
  const tel = telHref(boot.organization.phone);
  const heroTitle = tx(s, 'heroTitle', lang) ?? t('home.heroTitle');
  const heroSubtitle = tx(s, 'heroSubtitle', lang) ?? tx(s, 'tagline', lang) ?? t('home.heroSubtitle');
  const consult = tg ?? tel ?? `${href(lang, '/kontaktlar')}#ariza`;
  const address = tx({ address: boot.organization.address, translations: s.translations }, 'address', lang);

  const orgLd = {
    '@context': 'https://schema.org',
    '@type': 'EducationalOrganization',
    name,
    url: `${siteOrigin()}${href(lang, '/')}`,
    logo: absUrl(boot.organization.logoUrl),
    telephone: boot.organization.phone ?? undefined,
    email: s.email ?? undefined,
    address: boot.organization.address ? { '@type': 'PostalAddress', streetAddress: boot.organization.address, addressCountry: 'UZ' } : undefined,
    geo: s.mapLat && s.mapLng ? { '@type': 'GeoCoordinates', latitude: s.mapLat, longitude: s.mapLng } : undefined,
    sameAs: [tg, boot.organization.instagram, ...Object.values(s.socials ?? {})].filter(Boolean),
  };

  return (
    <>
      <JsonLd data={orgLd} />
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'WebSite', name, url: `${siteOrigin()}${href(lang, '/')}`, inLanguage: lang === 'ru' ? 'ru' : 'uz' }} />

      {/* hero */}
      <section className="relative overflow-hidden bg-[color:var(--sp-soft)]">
        <Container className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-gray-900 sm:text-5xl">{heroTitle}</h1>
            <p className="mt-5 max-w-xl text-lg text-gray-600">{heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonA href={href(lang, '/kurslar')}>{t('home.ctaCourses')}</ButtonA>
              <ButtonA href={consult} variant="outline">
                {tx(s, 'heroCta', lang) ?? t('home.ctaConsult')}
              </ButtonA>
            </div>
          </div>
          {home.stats.length ? (
            <dl className="grid grid-cols-2 gap-3">
              {home.stats.slice(0, 4).map((st, i) => (
                <div key={i} className="rounded-2xl bg-white p-5 shadow-sm">
                  <dt className="sr-only">{tx(st, 'label', lang)}</dt>
                  <dd className="text-3xl font-extrabold text-[color:var(--sp)]">{st.value}</dd>
                  <dd className="mt-1 text-sm text-gray-600">{tx(st, 'label', lang)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </Container>
      </section>

      <Section
        title={t('home.ourCourses')}
        action={
          <Link href={href(lang, '/kurslar')} className="text-sm font-semibold text-[color:var(--sp)] hover:underline">
            {t('home.allCourses')} →
          </Link>
        }
      >
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {home.courses.slice(0, 9).map((c, i) => (
            <CourseCard key={c.id} course={c} lang={lang} t={t} priority={i < 3} />
          ))}
        </div>
      </Section>

      {home.stats.length > 4 ? (
        <Section title={t('home.whyUs')} className="bg-gray-50">
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {home.stats.map((st, i) => (
              <div key={i} className="rounded-2xl bg-white p-6 text-center shadow-sm">
                <dd className="text-3xl font-extrabold text-[color:var(--sp)]">{st.value}</dd>
                <dt className="mt-1 text-sm text-gray-600">{tx(st, 'label', lang)}</dt>
              </div>
            ))}
          </dl>
        </Section>
      ) : null}

      {home.mentors.length ? (
        <Section
          title={t('home.ourMentors')}
          className="bg-gray-50"
          action={
            <Link href={href(lang, '/mentorlar')} className="text-sm font-semibold text-[color:var(--sp)] hover:underline">
              {t('home.allMentors')} →
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {home.mentors.slice(0, 8).map((m) => (
              <MentorCard key={m.id} mentor={m} lang={lang} t={t} />
            ))}
          </div>
        </Section>
      ) : null}

      {home.testimonials.length ? (
        <Section title={t('home.reviews')}>
          <div className="grid gap-5 md:grid-cols-3">
            {home.testimonials.slice(0, 6).map((r) => (
              <TestimonialCard key={r.id} item={r} lang={lang} />
            ))}
          </div>
        </Section>
      ) : null}

      {home.gallery.length ? (
        <Section title={t('home.gallery')} className="bg-gray-50">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {home.gallery.map((g) => (
              <div key={g.id} className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-gray-200">
                <SiteImage src={g.imageUrl} alt={tx(g, 'caption', lang) ?? ''} sizes="(max-width: 768px) 50vw, 25vw" className="object-cover" />
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {home.posts.length ? (
        <Section
          title={t('home.news')}
          action={
            <Link href={href(lang, '/yangiliklar')} className="text-sm font-semibold text-[color:var(--sp)] hover:underline">
              {t('home.allNews')} →
            </Link>
          }
        >
          <div className="grid gap-5 md:grid-cols-3">
            {home.posts.map((p) => (
              <PostCard key={p.id} post={p} lang={lang} t={t} />
            ))}
          </div>
        </Section>
      ) : null}

      {home.faqs.length ? (
        <Section title={t('home.faq')}>
          <div className="max-w-3xl">
            <FaqList items={home.faqs} lang={lang} />
          </div>
          <JsonLd
            data={{
              '@context': 'https://schema.org',
              '@type': 'FAQPage',
              mainEntity: home.faqs.map((f) => ({ '@type': 'Question', name: tx(f, 'question', lang), acceptedAnswer: { '@type': 'Answer', text: tx(f, 'answer', lang) } })),
            }}
          />
        </Section>
      ) : null}

      <Section className="pb-20">
        <div id="ariza" className="grid scroll-mt-24 gap-8 rounded-3xl bg-[color:var(--sp)] p-6 text-white sm:p-12 lg:grid-cols-2">
          <div className="space-y-3">
            <h2 className="text-2xl font-extrabold sm:text-3xl">{t('home.contactUs')}</h2>
            <p className="text-white/85">{t('home.contactText')}</p>
            {tel ? (
              <a href={tel} className="flex items-center gap-3 text-lg font-bold">
                <Phone className="h-5 w-5" aria-hidden /> {boot.organization.phone}
              </a>
            ) : null}
            {address ? (
              <p className="flex items-center gap-3">
                <MapPin className="h-5 w-5 shrink-0" aria-hidden /> {address}
              </p>
            ) : null}
            {tg ? (
              <ButtonA href={tg} variant="light">
                <Send className="h-4 w-4" aria-hidden /> {t('contacts.telegram')}
              </ButtonA>
            ) : null}
          </div>
          <LeadForm lang={lang} courses={boot.courses.map((c) => ({ slug: c.slug, name: tx(c, 'name', lang) ?? c.name }))} botUsername={boot.organization.botUsername} />
        </div>
      </Section>
    </>
  );
}
