import type { Metadata } from 'next';
import { pickText, type SiteLang } from '@edu-crm/shared';
import { absUrl, siteOrigin, type Bootstrap } from './data';
import { OG_LOCALE } from './dict';
import { href, type PublicLang } from './paths';

/** Canonical + hreflang links for a page that exists in all three languages. */
export function alternates(lang: PublicLang, path: string): Metadata['alternates'] {
  const o = siteOrigin();
  return {
    canonical: `${o}${href(lang, path)}`,
    languages: {
      'uz-Latn': `${o}${href('uz', path)}`,
      'uz-Cyrl': `${o}${href('uz-cyrl', path)}`,
      ru: `${o}${href('ru', path)}`,
      'x-default': `${o}${href('uz', path)}`,
    },
  };
}

export function siteName(boot: Bootstrap, lang: PublicLang): string {
  return pickText(boot.settings as unknown as Record<string, unknown>, 'siteName', lang as SiteLang) ?? boot.organization.name;
}

/** Metadata of one page: title "<page> — <site>", description, canonical/hreflang, Open Graph. */
export function pageMetadata(opts: {
  boot: Bootstrap | null;
  lang: PublicLang;
  path: string;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  type?: 'website' | 'article';
}): Metadata {
  const { boot, lang, path } = opts;
  const name = boot ? siteName(boot, lang) : '';
  const settings = (boot?.settings ?? {}) as unknown as Record<string, unknown>;
  const title = opts.title ? `${opts.title} — ${name}` : pickText(settings, 'seoTitle', lang as SiteLang) ?? name;
  const description = (opts.description ?? pickText(settings, 'seoDescription', lang as SiteLang) ?? pickText(settings, 'tagline', lang as SiteLang) ?? '').slice(0, 300) || undefined;
  const image = absUrl(opts.image ?? (settings.ogImageUrl as string | null) ?? boot?.organization.logoUrl ?? null);
  return {
    metadataBase: new URL(siteOrigin()),
    title,
    description,
    alternates: alternates(lang, path),
    openGraph: {
      type: opts.type ?? 'website',
      siteName: name,
      title,
      description,
      url: `${siteOrigin()}${href(lang, path)}`,
      locale: OG_LOCALE[lang],
      images: image ? [{ url: image }] : undefined,
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
  };
}
