import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Award, CalendarDays, Check, Clock, Laptop, Phone, Send } from 'lucide-react';
import { absUrl, getBootstrap, getCourse, siteOrigin, type CourseDetail } from '@/lib/site/data';
import { formatSum, getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata, siteName } from '@/lib/site/seo';
import { telegramUrl } from '@/components/public/chrome';
import { LeadForm } from '@/components/public/lead-form';
import {
  Breadcrumbs,
  ButtonA,
  Container,
  CourseCard,
  FaqList,
  JsonLd,
  MentorCard,
  RichText,
  Section,
  SiteImage,
  StatusBadge,
  TestimonialCard,
  categoryLabel,
  listItems,
  telHref,
  tx,
} from '@/components/public/ui';

export const revalidate = 60;

/** Rendered on first visit, then cached (ISR); refreshed by the CRM through revalidateTag. */
export function generateStaticParams() {
  return [];
}

type Props = { params: { lang: string; slug: string } };

async function load(slug: string, lang: PublicLang): Promise<CourseDetail> {
  if (!/^[a-z0-9-]{1,80}$/i.test(slug)) redirect(href(lang, '/kurslar'));
  const data = await getCourse(slug.toLowerCase());
  if (!data) redirect(href(lang, '/kurslar'));
  return data as CourseDetail;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  const course = await load(params.slug, lang);
  if ('hidden' in course && course.hidden) return {};
  return pageMetadata({
    boot: await getBootstrap(),
    lang,
    path: `/kurslar/${course.slug}`,
    title: tx(course, 'seoTitle', lang) ?? tx(course, 'name', lang),
    description: tx(course, 'seoDescription', lang) ?? tx(course, 'shortDescription', lang),
    image: course.ogImageUrl ?? course.imageUrl,
  });
}

export default async function CoursePage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const course = await load(params.slug, lang);
  // A course hidden from the site is not a 404 — old links land on the course list.
  if ('hidden' in course && course.hidden) redirect(href(lang, '/kurslar'));
  const boot = await getBootstrap();
  if (!boot) redirect(href(lang, '/kurslar'));

  const name = tx(course, 'name', lang) ?? course.name;
  const cat = categoryLabel(course.siteCategory, lang);
  const bot = boot.organization.botUsername?.replace(/^@/, '');
  // the bot opens this very course (t.me/<bot>?start=course_<slug>)
  const tg = bot ? `https://t.me/${bot}?start=course_${course.slug}` : telegramUrl(boot);
  const tel = telHref(boot.organization.phone);
  const applyHref = '#ariza';
  const audience = listItems(tx(course, 'audience', lang));
  const outcomes = listItems(tx(course, 'outcomes', lang));
  const looseTopics = course.topics.filter((tp) => !tp.moduleId);
  const pay = course.paymentOptions;
  const url = `${siteOrigin()}${href(lang, `/kurslar/${course.slug}`)}`;

  const facts = [
    course.durationWeeks ? { icon: CalendarDays, label: t('course.duration'), value: t('course.weeks', { n: course.durationWeeks }) } : null,
    course.hoursPractical || course.hoursTheory
      ? {
          icon: Clock,
          label: t('course.hours', { n: (course.hoursPractical ?? 0) + (course.hoursTheory ?? 0) }),
          value: [course.hoursPractical ? t('course.hoursPractical', { n: course.hoursPractical }) : null, course.hoursTheory ? t('course.hoursTheory', { n: course.hoursTheory }) : null].filter(Boolean).join(' · '),
        }
      : null,
    course.format ? { icon: Laptop, label: t('course.format'), value: t(`course.format.${course.format}`) } : null,
    tx(course, 'scheduleText', lang) ? { icon: CalendarDays, label: t('course.schedule'), value: tx(course, 'scheduleText', lang)! } : null,
    course.hasCertificate ? { icon: Award, label: t('course.certificate'), value: '✓' } : null,
  ].filter(Boolean) as { icon: typeof Clock; label: string; value: string }[];

  const courseLd = {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name,
    description: tx(course, 'shortDescription', lang) ?? undefined,
    url,
    image: absUrl(course.imageUrl),
    inLanguage: lang === 'ru' ? 'ru' : 'uz',
    provider: { '@type': 'EducationalOrganization', name: siteName(boot, lang), sameAs: siteOrigin() },
    offers: course.price ? { '@type': 'Offer', price: course.price, priceCurrency: 'UZS', availability: course.siteStatus === 'OPEN' ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder', url, category: 'Paid' } : undefined,
    hasCourseInstance: {
      '@type': 'CourseInstance',
      courseMode: course.format === 'ONLINE' ? 'online' : course.format === 'HYBRID' ? 'blended' : 'onsite',
      courseWorkload: course.durationWeeks ? `P${course.durationWeeks}W` : undefined,
      location: boot.organization.address ? { '@type': 'Place', name: siteName(boot, lang), address: boot.organization.address } : undefined,
      instructor: course.mentors.map((m) => ({ '@type': 'Person', name: tx(m, 'fullName', lang) ?? m.fullName })),
    },
  };

  return (
    <>
      <JsonLd data={courseLd} />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: t('nav.home'), item: `${siteOrigin()}${href(lang, '/')}` },
            { '@type': 'ListItem', position: 2, name: t('nav.courses'), item: `${siteOrigin()}${href(lang, '/kurslar')}` },
            { '@type': 'ListItem', position: 3, name, item: url },
          ],
        }}
      />
      {course.faqs.length ? (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: course.faqs.map((f) => ({ '@type': 'Question', name: tx(f, 'question', lang), acceptedAnswer: { '@type': 'Answer', text: tx(f, 'answer', lang) } })),
          }}
        />
      ) : null}

      {/* hero */}
      <section className="border-b border-gray-100 bg-[color:var(--sp-soft)]">
        <Container className="grid gap-10 py-10 sm:py-14 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <Breadcrumbs items={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.courses'), href: href(lang, '/kurslar') }, { label: name }]} />
            <div className="flex flex-wrap items-center gap-2">
              {cat ? <span className="text-sm font-semibold uppercase tracking-wide text-[color:var(--sp)]">{cat}</span> : null}
              <StatusBadge status={course.siteStatus} t={t} />
            </div>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-gray-900 sm:text-5xl">{name}</h1>
            {tx(course, 'shortDescription', lang) ? <p className="mt-4 max-w-2xl text-lg text-gray-600">{tx(course, 'shortDescription', lang)}</p> : null}
            {facts.length ? (
              <dl className="mt-8 grid gap-3 sm:grid-cols-2">
                {facts.map((f, i) => (
                  <div key={i} className="flex items-start gap-3 rounded-xl bg-white p-4 shadow-sm">
                    <f.icon className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--sp)]" aria-hidden />
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">{f.label}</dt>
                      <dd className="font-semibold text-gray-900">{f.value}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>

          {/* price / apply card */}
          <aside className="h-fit overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-lg lg:sticky lg:top-24">
            <div className="relative aspect-[16/9] bg-gradient-to-br from-[color:var(--sp)] to-[color:var(--sa)]">
              {course.imageUrl ? <SiteImage src={course.imageUrl} alt={name} sizes="(max-width: 1024px) 100vw, 40vw" className="object-cover" priority /> : null}
            </div>
            <div className="space-y-4 p-6">
              <div>
                <p className="text-sm text-gray-500">{t('course.price')}</p>
                {course.price ? (
                  <p className="text-3xl font-extrabold text-gray-900">{formatSum(course.price, lang)}</p>
                ) : (
                  <p className="text-xl font-bold text-gray-900">{t('course.priceOnRequest')}</p>
                )}
                {pay?.monthlyPrice ? (
                  <p className="text-sm text-gray-600">
                    {formatSum(pay.monthlyPrice, lang)} / {t('course.perMonth')}
                  </p>
                ) : null}
              </div>
              {pay && (pay.full || pay.monthly || pay.installments) ? (
                <ul className="flex flex-wrap gap-2 text-xs">
                  {(['full', 'monthly', 'installments'] as const)
                    .filter((k) => pay[k])
                    .map((k) => (
                      <li key={k} className="rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700">
                        {t(`course.pay.${k}`)}
                      </li>
                    ))}
                </ul>
              ) : null}
              {tx(course, 'discountText', lang) ? <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">{tx(course, 'discountText', lang)}</p> : null}
              <ButtonA href={applyHref} className="w-full">
                {t('course.apply')}
              </ButtonA>
              <div className="grid grid-cols-2 gap-2">
                {tel ? (
                  <ButtonA href={tel} variant="outline">
                    <Phone className="h-4 w-4" aria-hidden /> {t('course.call')}
                  </ButtonA>
                ) : null}
                {tg ? (
                  <ButtonA href={tg} variant="outline">
                    <Send className="h-4 w-4" aria-hidden /> Telegram
                  </ButtonA>
                ) : null}
              </div>
            </div>
          </aside>
        </Container>
      </section>

      {tx(course, 'fullDescription', lang) || audience.length || outcomes.length ? (
        <Section title={t('course.about')}>
          <div className="grid gap-10 lg:grid-cols-[1.3fr_1fr]">
            <RichText text={tx(course, 'fullDescription', lang)} className="text-gray-700" />
            <div className="space-y-8">
              {audience.length ? (
                <div>
                  <h3 className="mb-3 text-lg font-bold text-gray-900">{t('course.audience')}</h3>
                  <ul className="space-y-2">
                    {audience.map((a, i) => (
                      <li key={i} className="flex gap-2 text-gray-700">
                        <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden /> {a}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {outcomes.length ? (
                <div>
                  <h3 className="mb-3 text-lg font-bold text-gray-900">{t('course.outcomes')}</h3>
                  <ul className="space-y-2">
                    {outcomes.map((a, i) => (
                      <li key={i} className="flex gap-2 text-gray-700">
                        <Check className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--sp)]" aria-hidden /> {a}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </Section>
      ) : null}

      {course.topics.length ? (
        <Section title={t('course.program')} className="bg-gray-50">
          <div className="max-w-4xl space-y-3">
            {course.modules.map((m, mi) => {
              const topics = course.topics.filter((tp) => tp.moduleId === m.id);
              return (
                <details key={m.id} open={mi === 0} className="group rounded-2xl border border-gray-200 bg-white [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 p-5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[color:var(--sp)] text-sm font-bold text-white">{mi + 1}</span>
                    <span className="flex-1 text-lg font-bold text-gray-900">{tx(m, 'name', lang)}</span>
                    <span className="text-sm text-gray-500">
                      {[t('course.topics', { n: topics.length }), m.durationWeeks ? t('course.weeks', { n: m.durationWeeks }) : null, m.price ? formatSum(m.price, lang) : null].filter(Boolean).join(' · ')}
                    </span>
                  </summary>
                  <div className="border-t border-gray-100 p-5 pt-4">
                    {tx(m, 'description', lang) ? <RichText text={tx(m, 'description', lang)} className="mb-4 text-gray-600" /> : null}
                    <ol className="grid gap-2 sm:grid-cols-2">
                      {topics.map((tp, i) => (
                        <li key={i} className="flex gap-2 text-gray-700">
                          <span className="w-6 shrink-0 text-right text-sm font-semibold text-gray-400">{i + 1}.</span>
                          <span>
                            {tx(tp, 'title', lang)}
                            {tx(tp, 'details', lang) ? <span className="block text-sm text-gray-500">{tx(tp, 'details', lang)}</span> : null}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </details>
              );
            })}
            {looseTopics.length ? (
              <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <ol className="grid gap-2 sm:grid-cols-2">
                  {looseTopics.map((tp, i) => (
                    <li key={i} className="flex gap-2 text-gray-700">
                      <span className="w-6 shrink-0 text-right text-sm font-semibold text-gray-400">{i + 1}.</span>
                      <span>
                        {tx(tp, 'title', lang)}
                        {tx(tp, 'details', lang) ? <span className="block text-sm text-gray-500">{tx(tp, 'details', lang)}</span> : null}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        </Section>
      ) : null}

      {course.mentors.length ? (
        <Section title={t('course.mentors')}>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {course.mentors.map((m) => (
              <MentorCard key={m.id} mentor={m} lang={lang} t={t} />
            ))}
          </div>
        </Section>
      ) : null}

      {course.testimonials.length ? (
        <Section title={t('course.reviews')} className="bg-gray-50">
          <div className="grid gap-5 md:grid-cols-3">
            {course.testimonials.map((r) => (
              <TestimonialCard key={r.id} item={r} lang={lang} />
            ))}
          </div>
        </Section>
      ) : null}

      <section id="ariza" className="scroll-mt-20 bg-[color:var(--sp-soft)] py-12 sm:py-16">
        <Container className="max-w-2xl">
          <LeadForm
            lang={lang}
            title={`${t('course.apply')}: ${name}`}
            courses={boot.courses.map((c) => ({ slug: c.slug, name: tx(c, 'name', lang) ?? c.name }))}
            defaultCourse={course.slug}
            modules={course.modules.map((m) => ({ id: m.id, name: tx(m, 'name', lang) ?? m.name }))}
            botUsername={bot}
          />
        </Container>
      </section>

      {course.faqs.length ? (
        <Section title={t('course.faq')}>
          <div className="max-w-3xl">
            <FaqList items={course.faqs} lang={lang} />
          </div>
        </Section>
      ) : null}

      {course.related.length ? (
        <Section title={t('course.related')} className="bg-gray-50">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {course.related.map((c) => (
              <CourseCard key={c.id} course={c} lang={lang} t={t} />
            ))}
          </div>
        </Section>
      ) : null}
    </>
  );
}
