import Link from 'next/link';
import { Facebook, Instagram, LogIn, Menu, MessageCircle, Phone, Send, Youtube } from 'lucide-react';
import type { Bootstrap } from '@/lib/site/data';
import type { T } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { siteName } from '@/lib/site/seo';
import { LangSwitcher } from './client';
import { Container, categoryLabel, telHref, tx } from './ui';

export function telegramUrl(boot: Bootstrap): string | null {
  return boot.organization.telegram ?? boot.settings.socials?.telegram ?? boot.settings.socials?.telegramBot ?? null;
}

function navItems(lang: PublicLang, t: T) {
  return [
    { to: href(lang, '/kurslar'), label: t('nav.courses') },
    { to: href(lang, '/mentorlar'), label: t('nav.mentors') },
    { to: href(lang, '/yangiliklar'), label: t('nav.news') },
    { to: href(lang, '/biz-haqimizda'), label: t('nav.about') },
    { to: href(lang, '/kontaktlar'), label: t('nav.contacts') },
  ];
}

function Logo({ boot, lang }: { boot: Bootstrap; lang: PublicLang }) {
  const name = siteName(boot, lang);
  return (
    <Link href={href(lang, '/')} className="flex shrink-0 items-center gap-2.5">
      {boot.organization.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={boot.organization.logoUrl} alt="" width={40} height={40} className="h-10 w-10 rounded-xl object-contain" />
      ) : (
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[color:var(--sp)] to-indigo-900 text-lg font-extrabold text-white">{name.slice(0, 1)}</span>
      )}
      <span className="max-w-[160px] text-base font-extrabold leading-tight text-gray-900 sm:max-w-none">{name}</span>
    </Link>
  );
}

export function SiteHeader({ boot, lang, t, login }: { boot: Bootstrap; lang: PublicLang; t: T; login: string }) {
  const phone = boot.organization.phone;
  const items = navItems(lang, t);
  return (
    <header className="sticky top-0 z-40 border-b border-[color:var(--sp-line)] bg-white">
      <Container className="flex h-[72px] items-center gap-4">
        <Logo boot={boot} lang={lang} />
        <nav className="mx-auto hidden items-center gap-1 lg:flex" aria-label="Asosiy">
          {items.map((i) => (
            <Link key={i.to} href={i.to} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-700 transition hover:text-[color:var(--sp)]">
              {i.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          {phone ? (
            <a href={telHref(phone)} className="hidden items-center gap-1.5 text-sm font-semibold text-gray-900 xl:flex">
              <Phone className="h-4 w-4 text-[color:var(--sp)]" aria-hidden /> {phone}
            </a>
          ) : null}
          <div className="hidden sm:block">
            <LangSwitcher lang={lang} />
          </div>
          <a href={login} className="sp-shadow inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[color:var(--sp)] px-5 text-sm font-semibold text-white transition hover:brightness-110">
            <LogIn className="h-4 w-4" aria-hidden /> {t('nav.login')}
          </a>
          {/* mobile menu: <details> needs no JavaScript */}
          <details className="relative lg:hidden">
            <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-xl border border-gray-200 [&::-webkit-details-marker]:hidden" aria-label={t('nav.menu')}>
              <Menu className="h-5 w-5" aria-hidden />
            </summary>
            <div className="absolute right-0 top-12 w-64 rounded-2xl border border-gray-200 bg-white p-2 shadow-xl">
              {items.map((i) => (
                <Link key={i.to} href={i.to} className="block rounded-lg px-3 py-3 text-sm font-medium text-gray-800 hover:bg-gray-100">
                  {i.label}
                </Link>
              ))}
              <div className="mt-2 border-t border-gray-100 px-2 pt-3 sm:hidden">
                <LangSwitcher lang={lang} />
              </div>
            </div>
          </details>
        </div>
      </Container>
    </header>
  );
}

export function SocialLinks({ boot, className }: { boot: Bootstrap; className?: string }) {
  const s = boot.settings.socials ?? {};
  const links = [
    { url: telegramUrl(boot), icon: Send, label: 'Telegram' },
    { url: boot.organization.instagram ?? s.instagram, icon: Instagram, label: 'Instagram' },
    { url: s.youtube, icon: Youtube, label: 'YouTube' },
    { url: s.facebook, icon: Facebook, label: 'Facebook' },
    { url: s.tiktok, icon: MessageCircle, label: 'TikTok' },
  ].filter((l): l is { url: string; icon: typeof Send; label: string } => Boolean(l.url));
  if (!links.length) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${className ?? ''}`}>
      {links.map(({ url, icon: Icon, label }) => (
        <a key={label} href={url} target="_blank" rel="noopener noreferrer" aria-label={label} className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20">
          <Icon className="h-5 w-5" aria-hidden />
        </a>
      ))}
    </div>
  );
}

export function SiteFooter({ boot, lang, t }: { boot: Bootstrap; lang: PublicLang; t: T }) {
  const name = siteName(boot, lang);
  const year = new Date().getFullYear();
  const address = tx({ address: boot.organization.address, translations: boot.settings.translations }, 'address', lang);
  const workHours = tx(boot.settings, 'workHours', lang);
  return (
    <footer className="bg-gray-950 pb-24 pt-12 text-gray-300 lg:pb-12" style={{ backgroundColor: '#15112b' }}>
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 sm:px-6 md:grid-cols-3">
        <div>
          <p className="text-lg font-extrabold text-white">{name}</p>
          {tx(boot.settings, 'tagline', lang) ? <p className="mt-2 text-sm text-gray-400">{tx(boot.settings, 'tagline', lang)}</p> : null}
          <SocialLinks boot={boot} className="mt-4 text-white" />
        </div>
        <div>
          <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-400">{t('footer.courses')}</p>
          <ul className="grid gap-1.5 text-sm">
            {boot.courses.slice(0, 10).map((c) => (
              <li key={c.slug}>
                <Link href={href(lang, `/kurslar/${c.slug}`)} className="hover:text-white">
                  {tx(c, 'name', lang) ?? c.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2 text-sm">
          <p className="mb-3 font-semibold uppercase tracking-wide text-gray-400">{t('footer.company')}</p>
          {boot.organization.phone ? (
            <p>
              <a href={telHref(boot.organization.phone)} className="font-semibold text-white">
                {boot.organization.phone}
              </a>
            </p>
          ) : null}
          {boot.settings.phones?.map((p) => (
            <p key={p}>
              <a href={telHref(p)} className="hover:text-white">
                {p}
              </a>
            </p>
          ))}
          {address ? <p>{address}</p> : null}
          {workHours ? <p>{workHours}</p> : null}
          <p className="pt-2">
            {[
              [href(lang, '/biz-haqimizda'), t('nav.about')],
              [href(lang, '/kontaktlar'), t('nav.contacts')],
              [href(lang, '/yangiliklar'), t('nav.news')],
            ].map(([to, label], i) => (
              <span key={to}>
                {i > 0 ? ' · ' : null}
                <Link href={to!} className="hover:text-white">
                  {label}
                </Link>
              </span>
            ))}
          </p>
        </div>
      </div>
      <p className="mx-auto mt-10 max-w-6xl px-4 text-xs text-gray-400 sm:px-6">
        © {year} {boot.settings.legalName ?? name}. {t('footer.rights')}
      </p>
    </footer>
  );
}

/** Fixed bottom bar on phones: call / Telegram / apply. */
export function MobileCtaBar({ boot, lang, t }: { boot: Bootstrap; lang: PublicLang; t: T }) {
  const tg = telegramUrl(boot);
  const tel = telHref(boot.organization.phone);
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 gap-2 border-t border-gray-200 bg-white p-2 lg:hidden" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
      {tel ? (
        <a href={tel} className="flex min-h-[48px] flex-col items-center justify-center rounded-xl text-xs font-semibold text-gray-800 hover:bg-gray-100">
          <Phone className="h-5 w-5 text-[color:var(--sp)]" aria-hidden /> {t('mobile.call')}
        </a>
      ) : (
        <span />
      )}
      {tg ? (
        <a href={tg} target="_blank" rel="noopener noreferrer" className="flex min-h-[48px] flex-col items-center justify-center rounded-xl text-xs font-semibold text-gray-800 hover:bg-gray-100">
          <Send className="h-5 w-5 text-sky-500" aria-hidden /> {t('mobile.telegram')}
        </a>
      ) : (
        <span />
      )}
      <Link href={`${href(lang, '/kontaktlar')}#ariza`} className="flex min-h-[48px] items-center justify-center rounded-xl bg-[color:var(--sp)] text-sm font-bold text-white">
        {t('mobile.apply')}
      </Link>
    </div>
  );
}

export { categoryLabel };
