'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ImagePlus, Languages, Plus, Trash2, X } from 'lucide-react';
import { latinToCyrillic, type Permission } from '@edu-crm/shared';
import { uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Field, Input, Textarea } from '@/components/ui';

/* ───────────────────────────── types ───────────────────────────── */

export type Translations = Record<string, Record<string, string>> | null;

export interface TopicRow {
  title: string;
  details?: string | null;
  translations?: Translations;
}

export const SITE_MAX_IMAGE_MB = 8;

export const SITE_STATUS_COLOR = { OPEN: 'green', SOON: 'sky', CLOSED: 'gray' } as const;

/* ───────────────────────────── section nav ───────────────────────────── */

const TABS: { href: string; key: string; perm: Permission }[] = [
  { href: '/site', key: 'site.nav.overview', perm: 'site.read' },
  { href: '/site/courses', key: 'site.nav.courses', perm: 'site.read' },
  { href: '/site/mentors', key: 'site.nav.mentors', perm: 'site.read' },
  { href: '/site/posts', key: 'site.nav.posts', perm: 'site.read' },
  { href: '/site/testimonials', key: 'site.nav.testimonials', perm: 'site.read' },
  { href: '/site/gallery', key: 'site.nav.gallery', perm: 'site.read' },
  { href: '/site/faq', key: 'site.nav.faq', perm: 'site.read' },
  { href: '/site/approvals', key: 'site.nav.approvals', perm: 'site.write' },
  { href: '/site/settings', key: 'site.nav.settings', perm: 'site.read' },
];

export function SiteNav() {
  const pathname = usePathname();
  const { can } = useAuth();
  const { t } = useI18n();
  const tabs = TABS.filter((tab) => can(tab.perm));
  if (tabs.length < 2) return null;
  const active = (href: string) => (href === '/site' ? pathname === '/site' : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <nav className="mb-5 flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border border-white/70 bg-card/50 p-1.5 shadow-card backdrop-blur-xl dark:border-white/10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={clsx(
            'flex h-9 items-center whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition-all',
            active(tab.href) ? 'bg-primary text-primary-fg' : 'text-gray-700 hover:bg-card hover:text-gray-900'
          )}
        >
          {t(tab.key)}
        </Link>
      ))}
    </nav>
  );
}

/** Link to the public page; `siteUrl` empty → same origin (single-domain mode). */
export function siteHref(siteUrl: string | null | undefined, path: string): string {
  return `${(siteUrl ?? '').replace(/\/+$/, '')}${path}`;
}

/* ───────────────────────────── image field ───────────────────────────── */

export function ImageField({
  label,
  value,
  onChange,
  hint,
  aspect = 'aspect-video',
}: {
  label: string;
  value: string | null | undefined;
  onChange: (url: string | null) => void;
  hint?: string;
  aspect?: string;
}) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      toast.error(t('site.image.badType'));
      return;
    }
    if (file.size > SITE_MAX_IMAGE_MB * 1024 * 1024) {
      toast.error(t('site.image.tooBig', { n: SITE_MAX_IMAGE_MB }));
      return;
    }
    setBusy(true);
    try {
      const res = await uploadFile<{ url: string }>(file, '/site/uploads');
      onChange(res.data.url);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };

  return (
    <Field label={label} hint={hint ?? t('site.image.hint', { n: SITE_MAX_IMAGE_MB })}>
      <div className="flex items-start gap-3">
        <div className={clsx('relative w-40 shrink-0 overflow-hidden rounded-xl border border-dashed border-gray-300 bg-gray-50', aspect)}>
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-gray-300">
              <ImagePlus className="h-7 w-7" />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
          <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => ref.current?.click()}>
            <ImagePlus className="h-4 w-4" /> {value ? t('site.image.replace') : t('site.image.upload')}
          </Button>
          {value ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
              <X className="h-4 w-4" /> {t('site.image.remove')}
            </Button>
          ) : null}
        </div>
      </div>
    </Field>
  );
}

/* ───────────────────────────── translations ───────────────────────────── */

export interface TrField {
  key: string;
  label: string;
  multiline?: boolean;
}

/**
 * The base columns hold the uz-latn text; this edits the uz-cyrl and ru versions.
 * An empty uz-cyrl field is transliterated automatically on the site, so the
 * "auto" button is only for when the Cyrillic text needs hand corrections.
 */
export function TranslationsEditor({
  fields,
  base,
  value,
  onChange,
}: {
  fields: TrField[];
  base: Record<string, string | null | undefined>;
  value: Translations;
  onChange: (v: Translations) => void;
}) {
  const { t } = useI18n();
  const [lang, setLang] = useState<'uz-cyrl' | 'ru'>('ru');
  const current = value?.[lang] ?? {};

  const set = (key: string, text: string) => {
    const next: Record<string, Record<string, string>> = { ...(value ?? {}) };
    const fieldsOf = { ...(next[lang] ?? {}) };
    if (text) fieldsOf[key] = text;
    else delete fieldsOf[key];
    next[lang] = fieldsOf;
    onChange(next);
  };

  const autoCyrillic = () => {
    const filled: Record<string, string> = {};
    for (const f of fields) {
      const src = base[f.key];
      if (src) filled[f.key] = latinToCyrillic(src);
    }
    onChange({ ...(value ?? {}), 'uz-cyrl': filled });
    setLang('uz-cyrl');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['ru', 'uz-cyrl'] as const).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setLang(l)}
            className={clsx(
              'rounded-lg px-3 py-1.5 text-sm font-medium',
              lang === l ? 'bg-primary text-primary-fg' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            )}
          >
            {l === 'ru' ? 'Русский' : 'Ўзбекча (кирилл)'}
          </button>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={autoCyrillic} className="ml-auto">
          <Languages className="h-4 w-4" /> {t('site.tr.autoCyrillic')}
        </Button>
      </div>
      <p className="text-xs text-gray-500">{lang === 'uz-cyrl' ? t('site.tr.cyrHint') : t('site.tr.ruHint')}</p>
      {fields.map((f) => (
        <Field key={f.key} label={f.label} hint={base[f.key] ? `UZ: ${String(base[f.key]).slice(0, 140)}${String(base[f.key]).length > 140 ? '…' : ''}` : undefined}>
          {f.multiline ? (
            <Textarea rows={4} value={current[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
          ) : (
            <Input value={current[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
          )}
        </Field>
      ))}
    </div>
  );
}

/* ───────────────────────────── curriculum topics ───────────────────────────── */

/** Ordered list of topics: edit, reorder, remove, bulk-add (one per line). */
export function TopicsEditor({ value, onChange }: { value: TopicRow[]; onChange: (v: TopicRow[]) => void }) {
  const { t } = useI18n();
  const [bulk, setBulk] = useState('');

  const update = (i: number, patch: Partial<TopicRow>) => onChange(value.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  const addBulk = () => {
    const lines = bulk
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
      .filter(Boolean);
    if (!lines.length) return;
    onChange([...value, ...lines.map((title) => ({ title }))]);
    setBulk('');
  };

  return (
    <div className="space-y-3">
      {value.length === 0 ? <p className="text-sm text-gray-400">{t('site.topics.empty')}</p> : null}
      <ol className="space-y-2">
        {value.map((row, i) => (
          <li key={i} className="flex items-start gap-2 rounded-xl border border-gray-200 bg-card p-2">
            <span className="mt-2 w-6 shrink-0 text-right text-xs font-semibold text-gray-400">{i + 1}.</span>
            <div className="flex-1 space-y-1.5">
              <Input value={row.title} onChange={(e) => update(i, { title: e.target.value })} placeholder={t('site.topics.title')} />
              <Input value={row.details ?? ''} onChange={(e) => update(i, { details: e.target.value })} placeholder={t('site.topics.details')} className="text-xs" />
            </div>
            <div className="flex flex-col">
              <button type="button" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" onClick={() => move(i, -1)} aria-label="up">
                <ArrowUp className="h-4 w-4" />
              </button>
              <button type="button" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" onClick={() => move(i, 1)} aria-label="down">
                <ArrowDown className="h-4 w-4" />
              </button>
            </div>
            <button type="button" className="mt-1 rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="remove">
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ol>
      <Field label={t('site.topics.bulk')} hint={t('site.topics.bulkHint')}>
        <Textarea rows={3} value={bulk} onChange={(e) => setBulk(e.target.value)} />
      </Field>
      <Button type="button" variant="outline" size="sm" onClick={addBulk}>
        <Plus className="h-4 w-4" /> {t('site.topics.add')}
      </Button>
    </div>
  );
}

/* ───────────────────────────── misc ───────────────────────────── */

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm text-gray-700">
      <input type="checkbox" className="h-4 w-4 rounded border-gray-300 accent-brand-500" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** '' → null, numeric strings → numbers (for optional number inputs). */
export function numOrNull(v: string): number | null {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-3 mt-1 text-sm font-semibold uppercase tracking-wide text-gray-500">{children}</h3>;
}
