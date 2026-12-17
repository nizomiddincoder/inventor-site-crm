import { InlineKeyboard } from 'grammy';
import { formatCurrency, pickText, type SiteLang } from '@edu-crm/shared';
import { prisma } from './db';
import { env } from './config';
import { esc } from './menu';
import { tr, type BotLang } from './i18n';
import type { OrgInfo } from './identity';

/**
 * Courses as the bot shows them — live from the CRM. A centre that runs the public
 * website (courses marked "show on site") gets exactly the site's list, texts in the
 * visitor's language, the price only when the site shows it, and a link to the page.
 * Other centres keep the old behaviour: active courses.
 */
const SELECT = {
  id: true,
  slug: true,
  name: true,
  shortDescription: true,
  description: true,
  translations: true,
  price: true,
  showPrice: true,
  durationWeeks: true,
  durationMonths: true,
  hoursPractical: true,
  hoursTheory: true,
} as const;

export async function botCourses(organizationId: string) {
  const site = await prisma.course.findMany({
    where: { organizationId, deletedAt: null, showOnSite: true },
    select: SELECT,
    orderBy: [{ sitePosition: 'asc' }, { name: 'asc' }],
    take: 40,
  });
  if (site.length) return { courses: site, site: true };
  const active = await prisma.course.findMany({
    where: { organizationId, deletedAt: null, status: 'ACTIVE' },
    select: SELECT,
    orderBy: { name: 'asc' },
    take: 40,
  });
  return { courses: active, site: false };
}

type BotCourse = Awaited<ReturnType<typeof botCourses>>['courses'][number];

export function courseName(c: BotCourse, lang: BotLang): string {
  return pickText(c as unknown as Record<string, unknown>, 'name', lang as SiteLang) ?? c.name;
}

/** Link to the course page on the public website, or null (other centres / no SITE_URL). */
export function courseSiteUrl(org: OrgInfo, slug: string | null, lang: BotLang): string | null {
  if (!slug || !env.SITE_URL || !env.SITE_ORG_SLUG || org.slug !== env.SITE_ORG_SLUG) return null;
  const prefix = lang === 'ru' ? '/ru' : lang === 'uz-cyrl' ? '/uz-cyrl' : '';
  return `${env.SITE_URL.replace(/\/+$/, '')}${prefix}/kurslar/${slug}`;
}

export function courseListKeyboard(courses: BotCourse[], lang: BotLang, withUnsure: boolean, prefix: 'course' | 'apply'): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const c of courses) kb.text(courseName(c, lang).slice(0, 60), `${prefix}:${c.id}`).row();
  if (withUnsure) kb.text(tr(lang, 'courses.unsure'), 'apply:none');
  return kb;
}

/** Course card text + buttons (apply, site page, back to the list). */
export function courseCard(c: BotCourse, org: OrgInfo, lang: BotLang, siteMode: boolean): { text: string; keyboard: InlineKeyboard } {
  const name = courseName(c, lang);
  const about = pickText(c as unknown as Record<string, unknown>, 'shortDescription', lang as SiteLang) ?? (siteMode ? null : c.description);
  const price = Number(c.price);
  const showPrice = siteMode ? c.showPrice && price > 0 : price > 0;
  const hours = (c.hoursPractical ?? 0) + (c.hoursTheory ?? 0);
  const lines = [
    `📘 <b>${esc(name)}</b>`,
    about ? esc(about.slice(0, 600)) : null,
    '',
    c.durationWeeks
      ? `🗓 ${tr(lang, 'course.duration', { n: c.durationWeeks })}${hours ? ` · ${tr(lang, 'course.hours', { n: hours })}` : ''}`
      : c.durationMonths
        ? `🗓 ${c.durationMonths} oy`
        : null,
    `💰 ${showPrice ? tr(lang, 'course.price', { price: formatCurrency(price, org.currency) }) : tr(lang, 'course.priceAsk')}`,
  ].filter((l) => l !== null);
  const kb = new InlineKeyboard().text(tr(lang, 'course.apply'), `apply:${c.id}`).row();
  const url = courseSiteUrl(org, c.slug, lang);
  if (url) kb.url(tr(lang, 'course.site'), url).row();
  kb.text(tr(lang, 'course.back'), 'courses:list');
  return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n'), keyboard: kb };
}

export async function findBotCourse(organizationId: string, where: { id?: string; slug?: string }) {
  if (!where.id && !where.slug) return null;
  return prisma.course.findFirst({
    where: { organizationId, deletedAt: null, ...(where.id ? { id: where.id } : { slug: where.slug }) },
    select: SELECT,
  });
}
