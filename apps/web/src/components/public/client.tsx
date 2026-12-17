'use client';

import { useEffect, useState } from 'react';
import { href, splitLang, type PublicLang } from '@/lib/site/paths';

const LABELS: Record<PublicLang, string> = { uz: 'O‘zb', 'uz-cyrl': 'Ўзб', ru: 'Рус' };
const FULL: Record<PublicLang, string> = { uz: 'O‘zbekcha', 'uz-cyrl': 'Ўзбекча', ru: 'Русский' };

/** Same page in another language. Server render links to the language home; the exact path is filled in after load. */
export function LangSwitcher({ lang }: { lang: PublicLang }) {
  const [rest, setRest] = useState('/');
  const [search, setSearch] = useState('');
  useEffect(() => {
    setRest(splitLang(window.location.pathname).rest);
    setSearch(window.location.search);
  }, []);
  return (
    <div className="flex items-center rounded-xl border border-gray-200 bg-white p-0.5 text-xs font-semibold" role="group" aria-label="Til / Язык">
      {(['uz', 'uz-cyrl', 'ru'] as const).map((l) => (
        <a
          key={l}
          href={`${href(l, rest)}${search}`}
          hrefLang={l === 'uz' ? 'uz-Latn' : l === 'uz-cyrl' ? 'uz-Cyrl' : 'ru'}
          lang={l === 'ru' ? 'ru' : 'uz'}
          title={FULL[l]}
          aria-current={l === lang ? 'true' : undefined}
          className={`rounded-lg px-2 py-1.5 ${l === lang ? 'bg-[color:var(--sp)] text-white' : 'text-gray-600 hover:text-gray-900'}`}
        >
          {LABELS[l]}
        </a>
      ))}
    </div>
  );
}

/** Category chips over server-rendered course cards (cards are hidden by data-category, no refetch). */
export function CourseFilter({ categories, allLabel, emptyText }: { categories: { slug: string; label: string; count: number }[]; allLabel: string; emptyText: string }) {
  const [active, setActive] = useState<string>('');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('yonalish');
    if (q && categories.some((c) => c.slug === q)) setActive(q);
  }, [categories]);

  const [visible, setVisible] = useState(1);
  useEffect(() => {
    let n = 0;
    document.querySelectorAll<HTMLElement>('[data-category]').forEach((el) => {
      const show = !active || el.dataset.category === active;
      el.hidden = !show;
      if (show) n++;
    });
    setVisible(n);
  }, [active]);
  const choose = (slug: string) => {
    setActive(slug);
    const url = new URL(window.location.href);
    if (slug) url.searchParams.set('yonalish', slug);
    else url.searchParams.delete('yonalish');
    window.history.replaceState(null, '', url.toString());
  };

  const chip = (slug: string, label: string, count?: number) => (
    <button
      key={slug || 'all'}
      type="button"
      onClick={() => choose(slug)}
      aria-pressed={active === slug}
      className={`min-h-[40px] rounded-full border px-4 py-2 text-sm font-medium transition ${
        active === slug ? 'border-[color:var(--sp)] bg-[color:var(--sp)] text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-400'
      }`}
    >
      {label}
      {count !== undefined ? <span className="ml-1.5 opacity-60">{count}</span> : null}
    </button>
  );

  return (
    <div className="mb-8">
      <div className="flex flex-wrap gap-2">
        {chip('', allLabel)}
        {categories.map((c) => chip(c.slug, c.label, c.count))}
      </div>
      {visible === 0 ? <p className="mt-6 text-gray-500">{emptyText}</p> : null}
    </div>
  );
}
