import type { CSSProperties, ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { sans } from '@/lib/fonts';
import { notFound, redirect } from 'next/navigation';
import '../../site.css';
import { getBootstrap, loginUrl, siteOrigin } from '@/lib/site/data';
import { HTML_LANG, getT } from '@/lib/site/dict';
import { isPublicLang } from '@/lib/site/paths';
import { MobileCtaBar, SiteFooter, SiteHeader } from '@/components/public/chrome';
import { UtmCapture } from '@/components/public/lead-form';


export const revalidate = 60;

/** Nothing is pre-rendered at build time (the API is not running then); pages are rendered on first visit and cached (ISR). */
export function generateStaticParams() {
  return [];
}



const HEX = /^#[0-9a-f]{6}$/i;

export const viewport: Viewport = { themeColor: '#ffffff', width: 'device-width', initialScale: 1 };

export async function generateMetadata(): Promise<Metadata> {
  return { metadataBase: new URL(siteOrigin()), formatDetection: { telephone: false } };
}

export default async function SiteRootLayout({ children, params }: { children: ReactNode; params: { lang: string } }) {
  if (!isPublicLang(params.lang)) notFound();
  const lang = params.lang;
  const boot = await getBootstrap();
  // No site configured on this deployment (SITE_ORG_SLUG): the address opens the CRM, as before.
  if (!boot) redirect('/login');
  const t = getT(lang);
  const primary = [boot.settings.primaryColor, boot.organization.brandColor].find((c) => c && HEX.test(c)) ?? '#1d4ed8';
  const accent = boot.settings.accentColor && HEX.test(boot.settings.accentColor) ? boot.settings.accentColor : '#f59e0b';
  return (
    <html lang={HTML_LANG[lang]} className={sans.variable}>
      <body className="font-sans" style={{ '--sp': primary, '--sa': accent } as CSSProperties}>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">
          {lang === 'ru' ? 'К содержанию' : lang === 'uz-cyrl' ? 'Асосий қисмга' : 'Asosiy qismga'}
        </a>
        <SiteHeader boot={boot} lang={lang} t={t} login={loginUrl()} />
        <main id="main">{children}</main>
        <SiteFooter boot={boot} lang={lang} t={t} />
        <MobileCtaBar boot={boot} lang={lang} t={t} />
        <UtmCapture />
      </body>
    </html>
  );
}
