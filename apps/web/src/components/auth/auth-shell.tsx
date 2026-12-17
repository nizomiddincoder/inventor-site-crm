'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import clsx from 'clsx';
import { useEffect } from 'react';
import { BrandMark, useBrand } from '@/components/brand';
import { useI18n } from '@/lib/i18n';

/**
 * The frame shared by sign-in and demo sign-up: the sky, the brand, the language
 * switcher, the product's words beside a glass card.
 */
export function AuthShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { t, lang, setLang } = useI18n();
  const brand = useBrand();
  useEffect(() => {
    if (brand.name) document.title = brand.name;
  }, [brand.name]);

  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-20 lg:py-10"
    >
      {/* Brand, top left */}
      <Link href="/" className="absolute left-6 top-6 z-10 flex items-center gap-2.5">
        <BrandMark {...brand} className="h-10 w-10 rounded-xl" />
        <span className="text-lg font-extrabold leading-tight text-white drop-shadow">{brand.name ?? ''}</span>
      </Link>

      {/* Language switcher */}
      <div className="absolute right-4 top-4 z-10 flex items-center rounded-xl border border-white/80 bg-card/70 p-0.5 backdrop-blur">
        {(['uz', 'ru', 'en'] as const).map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            aria-pressed={lang === code}
            className={clsx('rounded-[0.375rem] px-2.5 py-1 text-xs font-semibold uppercase transition-colors', lang === code ? 'bg-primary text-primary-fg' : 'text-gray-500 hover:bg-gray-50')}
          >
            {code}
          </button>
        ))}
      </div>

      <div className="relative flex w-full max-w-6xl items-center justify-center gap-10 lg:justify-between">
        {/* The product's words */}
        <div className="hidden max-w-lg lg:block">
          <h1 className="text-4xl font-bold leading-tight tracking-tight text-gray-900 xl:text-5xl xl:leading-[1.15]">{t('login.hero.title')}</h1>
          <p className="mt-5 text-base leading-7 text-gray-700">{t('login.hero.subtitle')}</p>
          <p className="mt-8 text-xs text-gray-500">© {new Date().getFullYear()} {brand.name ?? ''}</p>
        </div>

        <div className={clsx('relative w-full shrink-0', wide ? 'max-w-xl lg:w-[34rem]' : 'max-w-md lg:w-[28rem]')}>
          {/* Thin arcs behind the card */}
          <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
            {[760, 980, 1200].map((size) => (
              <span
                key={size}
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/60 dark:border-white/10"
                style={{ width: size, height: size }}
              />
            ))}
          </div>
          <div className="relative w-full rounded-3xl border border-white/70 bg-white/55 p-8 shadow-[0_24px_60px_-28px_rgba(30,40,70,0.35)] backdrop-blur-xl dark:border-white/10 dark:bg-card/40">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
