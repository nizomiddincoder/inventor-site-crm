'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { InstagramCard } from '@/components/settings/instagram-card';
import { Button, Card, ErrorState, Field, Input, Skeleton, Textarea } from '@/components/ui';
import { ImageField, TranslationsEditor, numOrNull, type Translations } from '@/components/site/site-ui';

interface Settings {
  name: string;
  phone: string | null;
  address: string | null;
  telegram: string | null;
  instagram: string | null;
  logoUrl: string | null;
  siteName: string | null;
  tagline: string | null;
  heroTitle: string | null;
  heroSubtitle: string | null;
  heroCta: string | null;
  phones: string[];
  email: string | null;
  workHours: string | null;
  mapEmbedUrl: string | null;
  mapLat: number | null;
  mapLng: number | null;
  socials: Record<string, string> | null;
  primaryColor: string | null;
  accentColor: string | null;
  aboutText: string | null;
  legalName: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImageUrl: string | null;
  heroImageUrl: string | null;
  translations: Translations;
}

interface Stat {
  value: string;
  label: string;
  translations: Translations;
}

const EXTRA_SOCIALS = ['youtube', 'facebook', 'tiktok', 'telegramBot'] as const;
const TEXT_FIELDS = ['siteName', 'tagline', 'heroTitle', 'heroSubtitle', 'heroCta', 'address', 'workHours', 'aboutText', 'seoTitle', 'seoDescription'] as const;

export default function SiteSettingsPage() {
  const { t, tMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const canEdit = can('site.settings');
  const { data, loading, error, refetch } = useApiQuery<Settings>('/site/settings');
  const { data: statsData, refetch: refetchStats } = useApiQuery<Stat[]>('/site/stats');
  const [form, setForm] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stat[]>([]);
  const [tab, setTab] = useState('main');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setForm({ ...data, socials: data.socials ?? {}, phones: data.phones ?? [] });
  }, [data]);
  useEffect(() => {
    if (statsData) setStats(statsData.map((s) => ({ value: s.value, label: s.label, translations: s.translations })));
  }, [statsData]);

  if (loading && !data) return <Skeleton className="h-96" />;
  if (error || !data || !form) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm({ ...form, [k]: v });

  const save = async () => {
    setSaving(true);
    try {
      if (tab === 'stats') {
        const res = await api.put('/site/stats', { stats: stats.filter((s) => s.value.trim() && s.label.trim()) });
        toast.success(tMsg(res.message));
        void refetchStats();
      } else {
        const res = await api.put('/site/settings', {
          phone: form.phone || null,
          address: form.address,
          telegram: form.telegram || null,
          instagram: form.instagram || null,
          siteName: form.siteName,
          tagline: form.tagline,
          heroTitle: form.heroTitle,
          heroSubtitle: form.heroSubtitle,
          heroCta: form.heroCta,
          phones: form.phones.map((p) => p.trim()).filter(Boolean),
          email: form.email || null,
          workHours: form.workHours,
          mapEmbedUrl: form.mapEmbedUrl || null,
          mapLat: form.mapLat,
          mapLng: form.mapLng,
          socials: form.socials ?? {},
          primaryColor: form.primaryColor || null,
          accentColor: form.accentColor || null,
          aboutText: form.aboutText,
          legalName: form.legalName,
          seoTitle: form.seoTitle,
          seoDescription: form.seoDescription,
          ogImageUrl: form.ogImageUrl,
          heroImageUrl: form.heroImageUrl,
          translations: form.translations,
        });
        toast.success(tMsg(res.message));
        void refetch();
      }
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const tabs = [
    { key: 'main', label: t('site.settings.tab.main') },
    { key: 'contacts', label: t('site.settings.tab.contacts') },
    { key: 'about', label: t('site.settings.tab.about') },
    { key: 'stats', label: t('site.settings.tab.stats') },
    { key: 'seo', label: t('site.settings.tab.seo') },
    { key: 'tr', label: t('site.tr.title') },
  ];

  return (
    <div>
      <PageHeader title={t('site.settings.title')} description={t('site.settings.hint')} />
      <TabsList tabs={tabs} active={tab} onChange={setTab} className="mb-4" />
      <Card className="space-y-4 p-5">
        {tab === 'main' ? (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t('site.settings.siteName')} hint={t('site.settings.siteNameHint', { name: data.name })}>
                <Input value={form.siteName ?? ''} onChange={(e) => set('siteName', e.target.value)} />
              </Field>
              <Field label={t('site.settings.legalName')}>
                <Input value={form.legalName ?? ''} onChange={(e) => set('legalName', e.target.value)} />
              </Field>
            </div>
            <Field label={t('site.settings.tagline')}>
              <Input value={form.tagline ?? ''} onChange={(e) => set('tagline', e.target.value)} />
            </Field>
            <Field label={t('site.settings.heroTitle')}>
              <Input value={form.heroTitle ?? ''} onChange={(e) => set('heroTitle', e.target.value)} />
            </Field>
            <Field label={t('site.settings.heroSubtitle')}>
              <Textarea rows={2} value={form.heroSubtitle ?? ''} onChange={(e) => set('heroSubtitle', e.target.value)} />
            </Field>
            <ImageField label={t('site.settings.heroImage')} value={form.heroImageUrl} onChange={(v) => set('heroImageUrl', v)} hint={t('site.settings.heroImageHint')} />
            <div className="grid gap-4 md:grid-cols-3">
              <Field label={t('site.settings.heroCta')}>
                <Input value={form.heroCta ?? ''} onChange={(e) => set('heroCta', e.target.value)} placeholder="Bepul konsultatsiya" />
              </Field>
              <Field label={t('site.settings.primaryColor')}>
                <div className="flex gap-2">
                  <input type="color" value={form.primaryColor ?? '#1d4ed8'} onChange={(e) => set('primaryColor', e.target.value)} className="h-10 w-12 rounded border border-gray-200" />
                  <Input value={form.primaryColor ?? ''} onChange={(e) => set('primaryColor', e.target.value)} placeholder="#1d4ed8" />
                </div>
              </Field>
              <Field label={t('site.settings.accentColor')}>
                <div className="flex gap-2">
                  <input type="color" value={form.accentColor ?? '#f59e0b'} onChange={(e) => set('accentColor', e.target.value)} className="h-10 w-12 rounded border border-gray-200" />
                  <Input value={form.accentColor ?? ''} onChange={(e) => set('accentColor', e.target.value)} placeholder="#f59e0b" />
                </div>
              </Field>
            </div>
            <p className="text-xs text-gray-500">{t('site.settings.logoHint')}</p>
          </>
        ) : null}

        {tab === 'contacts' ? (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t('site.settings.phone')}>
                <Input value={form.phone ?? ''} onChange={(e) => set('phone', e.target.value)} placeholder="+998 90 000 00 00" />
              </Field>
              <Field label="Email">
                <Input type="email" value={form.email ?? ''} onChange={(e) => set('email', e.target.value)} />
              </Field>
            </div>
            <Field label={t('site.settings.phones')}>
              <div className="space-y-2">
                {form.phones.map((p, i) => (
                  <div key={i} className="flex gap-2">
                    <Input value={p} onChange={(e) => set('phones', form.phones.map((x, j) => (j === i ? e.target.value : x)))} />
                    <Button variant="ghost" size="sm" onClick={() => set('phones', form.phones.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                {form.phones.length < 5 ? (
                  <Button variant="outline" size="sm" onClick={() => set('phones', [...form.phones, ''])}>
                    <Plus className="h-4 w-4" /> {t('common.add')}
                  </Button>
                ) : null}
              </div>
            </Field>
            <Field label={t('site.settings.address')}>
              <Input value={form.address ?? ''} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label={t('site.settings.workHours')}>
              <Input value={form.workHours ?? ''} onChange={(e) => set('workHours', e.target.value)} placeholder="Du–Sha 9:00–19:00" />
            </Field>
            <Field label={t('site.settings.map')} hint={t('site.settings.mapHint')}>
              <Input value={form.mapEmbedUrl ?? ''} onChange={(e) => set('mapEmbedUrl', e.target.value)} placeholder="https://yandex.uz/map-widget/v1/?..." />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t('site.settings.lat')}>
                <Input value={form.mapLat ?? ''} onChange={(e) => set('mapLat', numOrNull(e.target.value))} placeholder="40.5286" />
              </Field>
              <Field label={t('site.settings.lng')}>
                <Input value={form.mapLng ?? ''} onChange={(e) => set('mapLng', numOrNull(e.target.value))} placeholder="70.9425" />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Telegram">
                <Input value={form.telegram ?? ''} onChange={(e) => set('telegram', e.target.value)} placeholder="https://t.me/..." />
              </Field>
              <Field label="Instagram">
                <Input value={form.instagram ?? ''} onChange={(e) => set('instagram', e.target.value)} placeholder="https://instagram.com/..." />
              </Field>
              {EXTRA_SOCIALS.map((s) => (
                <Field key={s} label={t(`site.settings.social.${s}`)}>
                  <Input
                    value={form.socials?.[s] ?? ''}
                    placeholder="https://"
                    onChange={(e) => set('socials', { ...(form.socials ?? {}), [s]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
          </>
        ) : null}

        {tab === 'about' ? (
          <Field label={t('site.settings.about')} hint={t('site.markupHint')}>
            <Textarea rows={14} value={form.aboutText ?? ''} onChange={(e) => set('aboutText', e.target.value)} />
          </Field>
        ) : null}

        {tab === 'stats' ? (
          <>
            <p className="text-sm text-gray-500">{t('site.settings.statsHint')}</p>
            {stats.map((s, i) => (
              <div key={i} className="grid items-end gap-3 rounded-xl border border-gray-200 p-3 md:grid-cols-[140px_1fr_1fr_auto]">
                <Field label={t('site.settings.statValue')}>
                  <Input value={s.value} onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} placeholder="1500+" />
                </Field>
                <Field label={t('site.settings.statLabel')}>
                  <Input value={s.label} onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="bitiruvchi" />
                </Field>
                <Field label="RU">
                  <Input
                    value={s.translations?.ru?.label ?? ''}
                    onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, translations: { ...(x.translations ?? {}), ru: { label: e.target.value } } } : x)))}
                  />
                </Field>
                <Button variant="ghost" size="sm" onClick={() => setStats(stats.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {stats.length < 8 ? (
              <Button variant="outline" size="sm" onClick={() => setStats([...stats, { value: '', label: '', translations: null }])}>
                <Plus className="h-4 w-4" /> {t('common.add')}
              </Button>
            ) : null}
          </>
        ) : null}

        {tab === 'seo' ? (
          <>
            <Field label={t('site.field.seoTitle')} hint={t('site.seo.titleHint')}>
              <Input maxLength={160} value={form.seoTitle ?? ''} onChange={(e) => set('seoTitle', e.target.value)} />
            </Field>
            <Field label={t('site.field.seoDescription')} hint={t('site.seo.descHint')}>
              <Textarea rows={2} maxLength={320} value={form.seoDescription ?? ''} onChange={(e) => set('seoDescription', e.target.value)} />
            </Field>
            <ImageField label={t('site.field.ogImageUrl')} value={form.ogImageUrl} onChange={(v) => set('ogImageUrl', v)} hint={t('site.seo.ogHint')} />
          </>
        ) : null}

        {tab === 'tr' ? (
          <TranslationsEditor
            fields={TEXT_FIELDS.map((k) => ({ key: k, label: t(`site.settings.${k === 'aboutText' ? 'about' : k}`), multiline: k === 'aboutText' || k === 'heroSubtitle' || k === 'seoDescription' }))}
            base={Object.fromEntries(TEXT_FIELDS.map((k) => [k, form[k]]))}
            value={form.translations}
            onChange={(v) => set('translations', v)}
          />
        ) : null}
      </Card>
      {canEdit ? (
        <div className="sticky bottom-0 mt-4 flex justify-end border-t border-gray-100 bg-gray-50/80 py-3 backdrop-blur">
          <Button onClick={save} loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      ) : null}
      <div className="mt-6">
        <InstagramCard />
      </div>
    </div>
  );
}
