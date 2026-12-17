import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { LeadForm } from '@/components/public/lead-form';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  BookOpenCheck,
  CalendarClock,
  FolderKanban,
  GraduationCap,
  Laptop,
  LifeBuoy,
  MapPin,
  MessagesSquare,
  Phone,
  PlayCircle,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  Users,
  UsersRound,
} from 'lucide-react';
import { absUrl, getBootstrap, getHome, siteOrigin } from '@/lib/site/data';
import { getT, type T } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata, siteName } from '@/lib/site/seo';
import { telegramUrl } from '@/components/public/chrome';
import {
  ButtonA,
  Container,
  CourseCard,
  Eyebrow,
  FaqList,
  JsonLd,
  MentorCard,
  PostCard,
  Section,
  SiteImage,
  TestimonialCard,
  categoryLabel,
  telHref,
  tx,
} from '@/components/public/ui';

export const revalidate = 60;

type Props = { params: { lang: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  return pageMetadata({ boot: await getBootstrap(), lang, path: '/' });
}

/** "Learn. Apply. Grow your career." → dark first sentence(s), the rest in the brand colour. */
function splitTitle(title: string): [string, string] {
  const nl = title.indexOf('\n');
  if (nl > 0) return [title.slice(0, nl).trim(), title.slice(nl + 1).trim()];
  const dot = title.search(/[.!?]\s/);
  if (dot > 0 && dot < title.length - 3) return [title.slice(0, dot + 1), title.slice(dot + 2)];
  const words = title.split(/\s+/);
  if (words.length < 4) return ['', title];
  const cut = Math.ceil(words.length / 3);
  return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}

const STAT_ICONS = [PlayCircle, UsersRound, Sparkles, Award];

function IconBubble({ children, size = 'md' }: { children: ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  const cls = { sm: 'h-10 w-10', md: 'h-14 w-14', lg: 'h-20 w-20' }[size];
  return (
    <span className={`flex ${cls} shrink-0 items-center justify-center rounded-full bg-[color:var(--sp-soft)] text-[color:var(--sp)] ring-8 ring-[color:var(--sp-tint)]`} aria-hidden>
      {children}
    </span>
  );
}

/** Decorative stand-in when the CRM has no hero picture yet. */
function HeroArt({ name }: { name: string }) {
  return (
    <div className="relative mx-auto aspect-[4/5] w-full max-w-[420px]">
      <div className="sp-card absolute inset-x-6 top-10 rotate-[-4deg] p-5">
        <div className="flex gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
        </div>
        <div className="mt-5 space-y-2.5">
          {[78, 52, 90, 40, 66, 84, 30].map((w, i) => (
            <div key={i} className="h-2.5 rounded-full" style={{ width: `${w}%`, background: i % 3 === 0 ? 'var(--sp)' : 'var(--sp-line)', opacity: i % 3 === 0 ? 0.8 : 1 }} />
          ))}
        </div>
      </div>
      <div className="absolute bottom-6 left-1/2 flex w-[78%] -translate-x-1/2 flex-col items-center rounded-3xl bg-gradient-to-br from-[color:var(--sp)] to-indigo-900 px-6 py-8 text-center text-white shadow-2xl">
        <GraduationCap className="h-14 w-14" aria-hidden />
        <p className="mt-3 text-xl font-bold leading-tight">{name}</p>
      </div>
    </div>
  );
}

function Features({ t }: { t: T }) {
  const items = [
    { icon: BookOpenCheck, k: 'f1' },
    { icon: GraduationCap, k: 'f2' },
    { icon: Users, k: 'f3' },
    { icon: FolderKanban, k: 'f4' },
    { icon: Award, k: 'f5' },
    { icon: LifeBuoy, k: 'f6' },
  ] as const;
  return (
    <ul className="grid grid-cols-2 gap-y-10 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-[color:var(--sp-line)]">
      {items.map(({ icon: Icon, k }) => (
        <li key={k} className="flex flex-col items-center px-4 text-center">
          <IconBubble>
            <Icon className="h-6 w-6" />
          </IconBubble>
          <h3 className="mt-5 font-bold leading-snug text-gray-900">{t(`home.${k}` as never)}</h3>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">{t(`home.${k}t` as never)}</p>
        </li>
      ))}
    </ul>
  );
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
  const [titleDark, titleBrand] = splitTitle(heroTitle);
  const heroSubtitle = tx(s, 'heroSubtitle', lang) ?? t('home.heroSubtitle');
  const consult = tg ?? tel ?? `${href(lang, '/kontaktlar')}#ariza`;
  const address = tx({ address: boot.organization.address, translations: s.translations }, 'address', lang);
  const categories = [...new Set(boot.courses.map((c) => c.siteCategory).filter((c): c is string => Boolean(c)))]
    .map((c) => categoryLabel(c, lang))
    .filter((c): c is string => Boolean(c));
  const faces = home.mentors.filter((m) => m.photoUrl).slice(0, 4);
  const showcase = home.courses.slice(0, 3);
  const coursesHref = href(lang, '/kurslar');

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
      <section className="sp-hero relative overflow-hidden">
        <Container className="grid items-center gap-12 pb-10 pt-12 sm:pt-16 lg:grid-cols-[1.05fr_1fr] lg:pb-14">
          <div>
            <Eyebrow>{tx(s, 'tagline', lang) ?? t('home.badge')}</Eyebrow>
            <h1 className="mt-6 text-[2.6rem] font-extrabold leading-[1.08] tracking-tight text-gray-900 sm:text-[3.4rem]">
              {titleDark ? <span className="block">{titleDark}</span> : null}
              <span className="block text-[color:var(--sp)]">{titleBrand}</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-gray-600">{heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <ButtonA href={coursesHref}>
                {t('home.ctaCourses')} <ArrowRight className="h-4 w-4" aria-hidden />
              </ButtonA>
              <a
                href={consult}
                {...(/^https?:/.test(consult) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="inline-flex min-h-[46px] items-center gap-2 text-sm font-semibold text-[color:var(--sp)] hover:underline"
              >
                <PlayCircle className="h-5 w-5" aria-hidden /> {tx(s, 'heroCta', lang) ?? t('home.ctaConsult')}
              </a>
            </div>
            <div className="mt-10 flex items-center gap-4">
              {faces.length ? (
                <div className="flex -space-x-3">
                  {faces.map((m) => (
                    <span key={m.id} className="relative h-10 w-10 overflow-hidden rounded-full border-2 border-white bg-[color:var(--sp-soft)]">
                      <SiteImage src={m.photoUrl!} alt="" sizes="40px" className="object-cover" />
                    </span>
                  ))}
                </div>
              ) : null}
              <div>
                <div className="flex gap-0.5 text-amber-400" aria-hidden>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} className="h-4 w-4 fill-current" />
                  ))}
                </div>
                <p className="mt-1 text-sm text-gray-600">{home.stats[0] ? `${home.stats[0].value} ${tx(home.stats[0], 'label', lang) ?? ''}`.trim() : t('home.proof')}</p>
              </div>
            </div>
          </div>

          <div className="relative">
            {/* decoration */}
            <svg className="absolute -left-2 top-6 hidden h-16 w-28 text-gray-900 lg:block" viewBox="0 0 120 60" fill="none" aria-hidden>
              <path d="M2 8c20 2 40 10 52 26 8 11 20 14 26 4 5-9-6-15-11-7-6 10 9 22 30 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <svg className="absolute -right-1 bottom-24 hidden h-8 w-8 text-gray-900 lg:block" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>

            <div className="relative grid items-end gap-4 sm:grid-cols-[1fr_auto]">
              <div className="relative">
                <div className="sp-blob absolute inset-x-4 bottom-0 top-10" aria-hidden />
                {s.heroImageUrl ? (
                  <div className="relative mx-auto aspect-[4/5] w-full max-w-[420px]">
                    <SiteImage src={s.heroImageUrl} alt={name} sizes="(max-width: 1024px) 90vw, 420px" className="object-contain object-bottom" priority />
                  </div>
                ) : (
                  <HeroArt name={name} />
                )}
              </div>
              {home.stats.length ? (
                <ul className="relative grid grid-cols-3 gap-3 sm:-ml-16 sm:mb-16 sm:grid-cols-1">
                  {home.stats.slice(0, 3).map((st, i) => {
                    const Icon = STAT_ICONS[i] ?? Sparkles;
                    return (
                      <li key={i} className="sp-card flex flex-col items-start gap-3 p-4 sm:min-w-[190px] sm:flex-row sm:items-center">
                        <IconBubble size="sm">
                          <Icon className="h-5 w-5" />
                        </IconBubble>
                        <div>
                          <p className="text-2xl font-extrabold leading-none text-gray-900">{st.value}</p>
                          <p className="mt-1 text-xs text-gray-600">{tx(st, 'label', lang)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </div>
        </Container>

        {categories.length ? (
          <Container className="pb-14">
            <div className="sp-card px-6 py-6">
              <p className="text-center text-sm font-medium text-gray-600">{t('home.directions')}</p>
              <ul className="mt-4 flex flex-wrap items-center justify-center gap-x-10 gap-y-3">
                {categories.map((c) => (
                  <li key={c}>
                    <Link href={coursesHref} className="text-lg font-extrabold tracking-tight text-gray-800 transition hover:text-[color:var(--sp)]">
                      {c}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </Container>
        ) : null}
      </section>

      {/* features */}
      <Section title={t('home.featTitle')}>
        <Features t={t} />
      </Section>

      {/* inside our courses */}
      {showcase.length ? (
        <section className="sp-band py-14 sm:py-16">
          <Container className="grid items-center gap-10 lg:grid-cols-[1fr_1.15fr]">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-gray-900 sm:text-[2rem]">{t('home.insideTitle')}</h2>
              <p className="mt-2 text-gray-600">{t('home.insideText')}</p>
              <ul className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
                {(
                  [
                    { icon: CalendarClock, k: 'i1' },
                    { icon: Laptop, k: 'i2' },
                    { icon: MessagesSquare, k: 'i3' },
                    { icon: RefreshCw, k: 'i4' },
                  ] as const
                ).map(({ icon: Icon, k }) => (
                  <li key={k} className="flex flex-col items-center text-center">
                    <IconBubble size="sm">
                      <Icon className="h-5 w-5" />
                    </IconBubble>
                    <h3 className="mt-3 text-sm font-bold text-gray-900">{t(`home.${k}` as never)}</h3>
                    <p className="mt-1 text-xs text-gray-600">{t(`home.${k}t` as never)}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="sp-card p-4 sm:p-5">
              <Link href={coursesHref} className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2.5 text-sm text-gray-600 ring-1 ring-gray-200 hover:ring-[color:var(--sp)]">
                <Search className="h-4 w-4" aria-hidden /> {t('home.search')}
              </Link>
              <div className="mt-4 grid gap-4 sm:grid-cols-[150px_1fr]">
                <ul className="hidden space-y-1 text-xs sm:block">
                  <li className="rounded-md bg-[color:var(--sp-soft)] px-2.5 py-1.5 font-semibold text-[color:var(--sp)]">{t('home.allDirections')}</li>
                  {categories.slice(0, 6).map((c) => (
                    <li key={c} className="truncate px-2.5 py-1.5 text-gray-600">
                      {c}
                    </li>
                  ))}
                </ul>
                <ul className="space-y-3">
                  {showcase.map((c) => {
                    const cname = tx(c, 'name', lang) ?? c.name;
                    return (
                      <li key={c.id} className="flex items-center gap-3 rounded-xl border border-[color:var(--sp-line)] p-2.5">
                        <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[color:var(--sp)] to-indigo-900">
                          {c.imageUrl ? <SiteImage src={c.imageUrl} alt="" sizes="96px" className="object-cover" /> : <BookOpenCheck className="absolute inset-0 m-auto h-6 w-6 text-white/90" aria-hidden />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-gray-900">{cname}</p>
                          <p className="mt-0.5 truncate text-xs text-gray-600">{[categoryLabel(c.siteCategory, lang), c.durationWeeks ? t('course.weeks', { n: c.durationWeeks }) : null].filter(Boolean).join(' · ')}</p>
                        </div>
                        <Link
                          href={href(lang, `/kurslar/${c.slug}`)}
                          className="shrink-0 rounded-md border border-[color:var(--sp)] px-3 py-1.5 text-xs font-semibold text-[color:var(--sp)] hover:bg-[color:var(--sp)] hover:text-white"
                          aria-label={`${t('home.view')}: ${cname}`}
                        >
                          {t('home.view')}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </Container>
        </section>
      ) : null}

      <Section
        title={t('home.ourCourses')}
        action={
          <Link href={coursesHref} className="text-sm font-semibold text-[color:var(--sp)] hover:underline">
            {t('home.allCourses')} →
          </Link>
        }
      >
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {home.courses.slice(0, 9).map((c) => (
            <CourseCard key={c.id} course={c} lang={lang} t={t} />
          ))}
        </div>
      </Section>

      {home.mentors.length ? (
        <Section
          title={t('home.ourMentors')}
          className="sp-band"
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
          <div className="grid gap-6 md:grid-cols-3">
            {home.testimonials.slice(0, 6).map((r) => (
              <TestimonialCard key={r.id} item={r} lang={lang} />
            ))}
          </div>
        </Section>
      ) : null}

      {home.gallery.length ? (
        <Section title={t('home.gallery')} className="sp-band">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {home.gallery.map((g) => (
              <div key={g.id} className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-[color:var(--sp-soft)]">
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
          <div className="grid gap-6 md:grid-cols-3">
            {home.posts.map((p) => (
              <PostCard key={p.id} post={p} lang={lang} t={t} />
            ))}
          </div>
        </Section>
      ) : null}

      {home.faqs.length ? (
        <Section title={t('home.faq')} className="sp-band">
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

      {/* call to action */}
      <section className="py-12 sm:py-16">
        <Container>
          <div className="sp-card flex flex-col items-center gap-8 px-6 py-8 sm:px-10 lg:flex-row">
            <IconBubble size="lg">
              <Trophy className="h-9 w-9" />
            </IconBubble>
            <div className="flex-1 text-center lg:text-left">
              <h2 className="text-2xl font-bold leading-tight tracking-tight text-gray-900">
                {t('home.ctaTitle1')}
                <br />
                {t('home.ctaTitle2')}
              </h2>
              <p className="mt-2 max-w-xl text-sm text-gray-600">{t('home.ctaText')}</p>
            </div>
            <div className="flex flex-col items-center gap-3">
              <ButtonA href="#ariza" className="min-w-[240px]">
                {t('home.ctaBtn')} <ArrowRight className="h-4 w-4" aria-hidden />
              </ButtonA>
              <p className="flex items-center gap-1.5 text-xs text-gray-600">
                <ShieldCheck className="h-4 w-4 text-[color:var(--sp)]" aria-hidden /> {t('home.ctaNote')}
              </p>
            </div>
          </div>
        </Container>
      </section>

      <section className="pb-20">
        <Container>
          <div id="ariza" className="grid scroll-mt-24 gap-8 rounded-3xl bg-gradient-to-br from-[color:var(--sp)] to-indigo-950 p-6 text-white sm:p-12 lg:grid-cols-2">
            <div className="space-y-4">
              <h2 className="text-2xl font-bold sm:text-3xl">{t('home.contactUs')}</h2>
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
        </Container>
      </section>
    </>
  );
}
