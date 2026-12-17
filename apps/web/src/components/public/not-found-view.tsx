import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';

/** Body of the site's 404 page. No hooks: used by the /topilmadi page and the not-found boundary. */
export function NotFoundView({ lang }: { lang: PublicLang }) {
  const t = getT(lang);
  const btn = 'inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 text-sm font-semibold';
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-6xl flex-col items-center justify-center px-4 py-20 text-center">
      <p className="text-7xl font-extrabold text-[color:var(--sp)]">404</p>
      <h1 className="mt-4 text-2xl font-extrabold text-gray-900 sm:text-3xl">{t('nf.title')}</h1>
      <p className="mt-3 max-w-md text-gray-600">{t('nf.text')}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <a href={href(lang, '/kurslar')} className={`${btn} bg-[color:var(--sp)] text-white`}>
          {t('nav.courses')}
        </a>
        <a href={href(lang, '/')} className={`${btn} border border-gray-300 text-gray-800`}>
          {t('nav.home')}
        </a>
      </div>
    </div>
  );
}
