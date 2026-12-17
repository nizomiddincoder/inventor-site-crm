import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Award, CalendarDays, Clock, Laptop, Quote, Star } from 'lucide-react';
import { SITE_CATEGORY_LABELS, pickText, type SiteCategory, type SiteLang } from '@edu-crm/shared';
import type { CourseCard as CourseCardData, Faq, Mentor, PostCard as PostCardData, Testimonial } from '@/lib/site/data';
import { formatSum, type T } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';

/** Text of a row in a language (translation → base; uz-cyrl is transliterated automatically). */
export function tx(row: unknown, field: string, lang: PublicLang): string | null {
  return pickText(row as Record<string, unknown>, field, lang as SiteLang);
}

export function categoryLabel(c: string | null | undefined, lang: PublicLang): string | null {
  if (!c) return null;
  return SITE_CATEGORY_LABELS[c as SiteCategory]?.[lang as SiteLang] ?? null;
}

export function telHref(phone: string | null | undefined): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : undefined;
}

/* ───────────────────────── rich text (plain text + tiny markup, always escaped) ───────────────────────── */

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part
  );
}

/** Blank line = paragraph, "- " lines = list, **bold**. React escapes everything — no HTML from the CRM is rendered. */
export function RichText({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text) return null;
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className={`space-y-3 leading-relaxed ${className ?? ''}`}>
      {blocks.map((block, i) => {
        const lines = block.split('\n');
        if (lines.every((l) => /^\s*[-•*]\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-1.5 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*[-•*]\s+/, ''))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i}>
            {lines.map((l, j) => (
              <span key={j}>
                {j > 0 ? <br /> : null}
                {inline(l)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/** Lines of a list field ("- a\n- b" or "a\nb"). */
export function listItems(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
}

/* ───────────────────────── images ───────────────────────── */

/** Uploaded images go through next/image (resized, WebP/AVIF); external links are plain lazy <img>. */
export function SiteImage({
  src,
  alt,
  sizes,
  className,
  priority,
}: {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
}) {
  if (src.startsWith('/uploads/')) {
    return <Image src={src} alt={alt} fill sizes={sizes} className={className} priority={priority} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading={priority ? 'eager' : 'lazy'} decoding="async" className={`absolute inset-0 h-full w-full ${className ?? ''}`} />;
}

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

/* ───────────────────────── layout pieces ───────────────────────── */

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-6xl px-4 sm:px-6 ${className ?? ''}`}>{children}</div>;
}

export function Section({ title, action, children, className, id }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`py-12 sm:py-16 ${className ?? ''}`}>
      <Container>
        {title ? (
          <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
            <h2 className="max-w-2xl text-2xl font-bold tracking-tight text-gray-900 sm:text-[2rem] sm:leading-tight">{title}</h2>
            {action}
          </div>
        ) : null}
        {children}
      </Container>
    </section>
  );
}

export function PageHero({ title, text, crumbs }: { title: string; text?: string | null; crumbs?: { label: string; href?: string }[] }) {
  return (
    <div className="sp-hero border-b border-[color:var(--sp-line)]">
      <Container className="py-10 sm:py-14">
        {crumbs?.length ? <Breadcrumbs items={crumbs} /> : null}
        <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 sm:text-4xl">{title}</h1>
        {text ? <p className="mt-3 max-w-2xl text-lg text-gray-600">{text}</p> : null}
      </Container>
    </div>
  );
}

export function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="breadcrumb" className="mb-4 text-sm text-gray-600">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-1.5">
            {i > 0 ? <span aria-hidden>/</span> : null}
            {it.href ? (
              <Link href={it.href} className="hover:text-[color:var(--sp)]">
                {it.label}
              </Link>
            ) : (
              <span className="text-gray-700">{it.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Small rounded label above a hero title. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="inline-flex rounded-full border border-[color:var(--sp-line)] bg-white/70 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--sp)]">{children}</p>
  );
}

export function ButtonA({ href: to, children, variant = 'primary', className, external }: { href: string; children: ReactNode; variant?: 'primary' | 'outline' | 'light'; className?: string; external?: boolean }) {
  const cls = {
    primary: 'sp-shadow bg-[color:var(--sp)] text-white hover:brightness-110',
    outline: 'border border-[color:var(--sp-line)] bg-white text-gray-900 hover:border-[color:var(--sp)] hover:text-[color:var(--sp)]',
    light: 'bg-white text-gray-900 hover:bg-gray-100',
  }[variant];
  const base = `inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold transition ${cls} ${className ?? ''}`;
  if (external || /^(https?:|tel:|mailto:)/.test(to)) {
    return (
      <a href={to} className={base} {...(/^https?:/.test(to) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        {children}
      </a>
    );
  }
  return (
    <Link href={to} className={base}>
      {children}
    </Link>
  );
}

/* ───────────────────────── cards ───────────────────────── */

export function StatusBadge({ status, t }: { status: CourseCardData['siteStatus']; t: T }) {
  if (status === 'OPEN') return null;
  const cls = status === 'SOON' ? 'bg-sky-100 text-sky-800' : 'bg-gray-200 text-gray-700';
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{t(`course.status.${status}`)}</span>;
}

/** heading: h2 on list pages (right under the page h1), h3 inside a section. */
export function CourseCard({ course, lang, t, priority, heading: H = 'h3' }: { course: CourseCardData; lang: PublicLang; t: T; priority?: boolean; heading?: 'h2' | 'h3' }) {
  const name = tx(course, 'name', lang) ?? course.name;
  const short = tx(course, 'shortDescription', lang);
  const cat = categoryLabel(course.siteCategory, lang);
  const hours = (course.hoursPractical ?? 0) + (course.hoursTheory ?? 0);
  return (
    <Link
      href={href(lang, `/kurslar/${course.slug}`)}
      className="sp-card group flex h-full flex-col overflow-hidden transition hover:-translate-y-1"
    >
      <div className="relative aspect-[16/9] bg-gradient-to-br from-[color:var(--sp)] to-indigo-900">
        {course.imageUrl ? (
          <SiteImage src={course.imageUrl} alt={name} sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" className="object-cover" priority={priority} />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center p-4 text-center text-2xl font-extrabold text-white/90">{name}</span>
        )}
        <div className="absolute left-3 top-3 flex gap-1.5">
          <StatusBadge status={course.siteStatus} t={t} />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-5">
        {cat ? <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--sp)]">{cat}</p> : null}
        <H className="mt-1 text-lg font-bold text-gray-900 group-hover:text-[color:var(--sp)]">{name}</H>
        {short ? <p className="mt-2 line-clamp-3 text-sm text-gray-600">{short}</p> : null}
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-gray-500">
          {course.durationWeeks ? (
            <span className="flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden /> {t('course.weeks', { n: course.durationWeeks })}
            </span>
          ) : null}
          {hours ? (
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" aria-hidden /> {t('course.hours', { n: hours })}
            </span>
          ) : null}
          {course.format ? (
            <span className="flex items-center gap-1">
              <Laptop className="h-3.5 w-3.5" aria-hidden /> {t(`course.format.${course.format}`)}
            </span>
          ) : null}
          {course.hasCertificate ? (
            <span className="flex items-center gap-1">
              <Award className="h-3.5 w-3.5" aria-hidden /> {t('course.certificate')}
            </span>
          ) : null}
        </div>
        <div className="mt-auto flex items-center justify-between pt-4">
          <span className="font-bold text-gray-900">{course.price ? formatSum(course.price, lang) : <span className="text-sm font-medium text-gray-500">{t('course.priceOnRequest')}</span>}</span>
          <span className="text-sm font-semibold text-[color:var(--sp)]">{t('course.more')} →</span>
        </div>
      </div>
    </Link>
  );
}

export function MentorCard({ mentor, lang, t, heading: H = 'h3' }: { mentor: Mentor; lang: PublicLang; t: T; heading?: 'h2' | 'h3' }) {
  const name = tx(mentor, 'fullName', lang) ?? mentor.fullName;
  const title = tx(mentor, 'title', lang);
  const body = (
    <>
      <div className="relative mx-auto aspect-square w-full overflow-hidden rounded-2xl bg-[color:var(--sp-soft)]">
        {mentor.photoUrl ? (
          <SiteImage src={mentor.photoUrl} alt={name} sizes="(max-width: 640px) 50vw, 25vw" className="object-cover" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-4xl font-extrabold text-gray-300">{name.slice(0, 1)}</span>
        )}
      </div>
      <H className="mt-3 font-bold text-gray-900">{name}</H>
      {title ? <p className="text-sm text-gray-600">{title}</p> : null}
      {mentor.experienceYears ? <p className="mt-1 text-xs text-gray-500">{t('mentor.experience', { n: mentor.experienceYears })}</p> : null}
    </>
  );
  return mentor.slug ? (
    <Link href={href(lang, `/mentorlar/${mentor.slug}`)} className="block rounded-2xl p-2 transition hover:bg-[color:var(--sp-tint)]">
      {body}
    </Link>
  ) : (
    <div className="p-2">{body}</div>
  );
}

export function TestimonialCard({ item, lang }: { item: Testimonial; lang: PublicLang }) {
  const course = item.course ? tx(item.course, 'name', lang) : null;
  const workplace = tx(item, 'workplace', lang);
  return (
    <figure className="sp-card flex h-full flex-col p-6">
      <Quote className="h-6 w-6 text-[color:var(--sp)] opacity-60" aria-hidden />
      {item.rating ? (
        <div className="mt-2 flex gap-0.5 text-amber-400" aria-label={`${item.rating}/5`}>
          {Array.from({ length: item.rating }).map((_, i) => (
            <Star key={i} className="h-4 w-4 fill-current" aria-hidden />
          ))}
        </div>
      ) : null}
      <blockquote className="mt-3 flex-1 text-gray-700">
        <RichText text={tx(item, 'text', lang)} />
      </blockquote>
      <figcaption className="mt-5 flex items-center gap-3">
        <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full bg-gray-100">
          {item.photoUrl ? (
            <SiteImage src={item.photoUrl} alt={item.authorName} sizes="44px" className="object-cover" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center font-bold text-gray-400">{item.authorName.slice(0, 1)}</span>
          )}
        </div>
        <div>
          <p className="font-semibold text-gray-900">{item.authorName}</p>
          <p className="text-xs text-gray-500">{[course, workplace].filter(Boolean).join(' · ')}</p>
        </div>
      </figcaption>
    </figure>
  );
}

/** FAQ as native <details> — works without JavaScript. */
export function FaqList({ items, lang }: { items: Faq[]; lang: PublicLang }) {
  return (
    <div className="sp-card divide-y divide-[color:var(--sp-line)]">
      {items.map((f) => (
        <details key={f.id} className="group p-5 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer list-none items-start justify-between gap-4 font-semibold text-gray-900">
            {tx(f, 'question', lang)}
            <span className="mt-0.5 text-xl leading-none text-gray-400 transition group-open:rotate-45" aria-hidden>
              +
            </span>
          </summary>
          <RichText text={tx(f, 'answer', lang)} className="mt-3 text-gray-600" />
        </details>
      ))}
    </div>
  );
}

export function formatDateLong(iso: string | null | undefined, lang: PublicLang): string {
  if (!iso) return '';
  const d = new Date(iso);
  const locale = lang === 'ru' ? 'ru-RU' : 'uz-Latn-UZ';
  try {
    const s = d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Tashkent' });
    return s;
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function PostCard({ post, lang, t, heading: H = 'h3' }: { post: PostCardData; lang: PublicLang; t: T; heading?: 'h2' | 'h3' }) {
  const title = tx(post, 'title', lang) ?? post.title;
  const img = post.images[0];
  return (
    <Link href={href(lang, `/yangiliklar/${post.slug}`)} className="sp-card group flex h-full flex-col overflow-hidden transition hover:-translate-y-1">
      <div className="relative aspect-[16/9] bg-gray-100">
        {img ? <SiteImage src={img} alt={title} sizes="(max-width: 640px) 100vw, 33vw" className="object-cover" /> : null}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <p className="text-xs text-gray-500">{formatDateLong(post.publishedAt, lang)}</p>
        <H className="mt-1 font-bold text-gray-900 group-hover:text-[color:var(--sp)]">{title}</H>
        {tx(post, 'excerpt', lang) ? <p className="mt-2 line-clamp-3 text-sm text-gray-600">{tx(post, 'excerpt', lang)}</p> : null}
        <span className="mt-auto pt-4 text-sm font-semibold text-[color:var(--sp)]">{t('news.readMore')} →</span>
      </div>
    </Link>
  );
}
