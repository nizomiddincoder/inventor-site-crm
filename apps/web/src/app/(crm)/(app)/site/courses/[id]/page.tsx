'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { SITE_CATEGORIES, SITE_CATEGORY_LABELS, slugify } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { Dialog, ConfirmDialog } from '@/components/dialog';
import { Badge, Button, ButtonLink, Card, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { FaqDialog, type FaqRow } from '@/components/site/faq-dialog';
import {
  ImageField,
  SITE_STATUS_COLOR,
  SectionTitle,
  Toggle,
  TopicsEditor,
  TranslationsEditor,
  numOrNull,
  siteHref,
  type TopicRow,
  type Translations,
} from '@/components/site/site-ui';

interface ModuleRow {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  hoursPractical: number | null;
  hoursTheory: number | null;
  durationWeeks: number | null;
  price: number | null;
  showPrice: boolean;
  position: number;
  translations: Translations;
}

interface TopicFull extends TopicRow {
  id: string;
  moduleId: string | null;
}

interface PaymentOptions {
  full?: boolean;
  monthly?: boolean;
  installments?: boolean;
  monthlyPrice?: number | null;
  note?: string | null;
}

interface CourseSite {
  id: string;
  name: string;
  slug: string | null;
  price: number;
  showPrice: boolean;
  shortDescription: string | null;
  fullDescription: string | null;
  imageUrl: string | null;
  siteCategory: string | null;
  hoursPractical: number | null;
  hoursTheory: number | null;
  durationWeeks: number | null;
  scheduleText: string | null;
  format: 'OFFLINE' | 'ONLINE' | 'HYBRID' | null;
  paymentOptions: PaymentOptions | null;
  discountText: string | null;
  audience: string | null;
  outcomes: string | null;
  hasCertificate: boolean;
  siteStatus: 'OPEN' | 'CLOSED' | 'SOON';
  showOnSite: boolean;
  sitePosition: number;
  legacyPaths: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  ogImageUrl: string | null;
  translations: Translations;
  modules: ModuleRow[];
  topics: TopicFull[];
  mentors: { id: string; fullName: string; photoUrl: string | null; title: string | null }[];
  faqs: FaqRow[];
  missing: string[];
  siteUrl: string | null;
}

/** Editable copy of the course's own fields (strings for the inputs). */
type Form = Omit<CourseSite, 'modules' | 'topics' | 'mentors' | 'faqs' | 'missing' | 'siteUrl' | 'id'> & {
  priceText: string;
  hoursPracticalText: string;
  hoursTheoryText: string;
  durationWeeksText: string;
  legacyText: string;
};

function toForm(c: CourseSite): Form {
  const { modules: _m, topics: _t, mentors: _me, faqs: _f, missing: _mi, siteUrl: _s, id: _id, ...rest } = c;
  return {
    ...rest,
    priceText: String(c.price ?? ''),
    hoursPracticalText: c.hoursPractical?.toString() ?? '',
    hoursTheoryText: c.hoursTheory?.toString() ?? '',
    durationWeeksText: c.durationWeeks?.toString() ?? '',
    legacyText: c.legacyPaths.join('\n'),
    paymentOptions: c.paymentOptions ?? { full: true },
  };
}

const TR_FIELDS = (t: (k: string) => string) => [
  { key: 'name', label: t('site.field.name') },
  { key: 'shortDescription', label: t('site.field.shortDescription'), multiline: true },
  { key: 'fullDescription', label: t('site.field.fullDescription'), multiline: true },
  { key: 'scheduleText', label: t('site.field.scheduleText') },
  { key: 'audience', label: t('site.field.audience'), multiline: true },
  { key: 'outcomes', label: t('site.field.outcomes'), multiline: true },
  { key: 'discountText', label: t('site.field.discountText') },
  { key: 'seoTitle', label: t('site.field.seoTitle') },
  { key: 'seoDescription', label: t('site.field.seoDescription'), multiline: true },
];

export default function SiteCourseEditPage() {
  const params = useParams<{ id: string }>();
  const { t, lang, tMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const canWrite = can('site.write');
  const { data, loading, error, refetch } = useApiQuery<CourseSite>(`/site/courses/${params.id}`);
  const [tab, setTab] = useState('main');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setForm(toForm(data));
  }, [data]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const res = await api.patch(`/site/courses/${params.id}`, {
        name: form.name,
        slug: form.slug?.trim() ? form.slug.trim() : null,
        price: Number(form.priceText || 0),
        showPrice: form.showPrice,
        shortDescription: form.shortDescription,
        fullDescription: form.fullDescription,
        imageUrl: form.imageUrl,
        siteCategory: form.siteCategory || null,
        hoursPractical: numOrNull(form.hoursPracticalText),
        hoursTheory: numOrNull(form.hoursTheoryText),
        durationWeeks: numOrNull(form.durationWeeksText),
        scheduleText: form.scheduleText,
        format: form.format || null,
        paymentOptions: form.paymentOptions,
        discountText: form.discountText,
        audience: form.audience,
        outcomes: form.outcomes,
        hasCertificate: form.hasCertificate,
        siteStatus: form.siteStatus,
        showOnSite: form.showOnSite,
        sitePosition: Number(form.sitePosition) || 0,
        legacyPaths: form.legacyText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        seoTitle: form.seoTitle,
        seoDescription: form.seoDescription,
        ogImageUrl: form.ogImageUrl,
        translations: form.translations,
      });
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-60" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (error || !data || !form) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const tabs = [
    { key: 'main', label: t('site.course.tab.main') },
    { key: 'price', label: t('site.course.tab.price') },
    { key: 'program', label: t('site.course.tab.program') },
    { key: 'mentors', label: t('site.course.tab.mentors') },
    { key: 'faq', label: t('site.course.tab.faq') },
    { key: 'seo', label: t('site.course.tab.seo') },
  ];
  const ownSave = ['main', 'price', 'seo'].includes(tab);

  return (
    <div>
      <Link href="/site/courses" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('site.courses.title')}
      </Link>
      <PageHeader
        title={data.name}
        description={data.slug ? `/kurslar/${data.slug}` : t('site.courses.noSlug')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge color={SITE_STATUS_COLOR[data.siteStatus]}>{t(`site.siteStatus.${data.siteStatus}`)}</Badge>
            {data.showOnSite ? <Badge color="green">{t('site.course.onSite')}</Badge> : <Badge>{t('site.course.hidden')}</Badge>}
            {data.slug ? (
              <ButtonLink href={siteHref(data.siteUrl, `/kurslar/${data.slug}`)} variant="outline">
                <ExternalLink className="h-4 w-4" /> {t('site.viewOnSite')}
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      {data.missing.length ? (
        <Card className="mb-4 flex flex-wrap items-center gap-2 border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span className="font-medium">{t('site.missing.short')}:</span>
          {data.missing.map((f) => (
            <Badge key={f} color="amber">
              {t(`site.field.${f}`)}
            </Badge>
          ))}
        </Card>
      ) : null}

      <TabsList tabs={tabs} active={tab} onChange={setTab} className="mb-4" />

      {tab === 'main' ? (
        <Card className="space-y-4 p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.field.name')} required hint={t('site.course.nameHint')}>
              <Input value={form.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label={t('site.field.slug')} hint={t('site.course.slugHint')}>
              <div className="flex gap-2">
                <Input value={form.slug ?? ''} onChange={(e) => set('slug', e.target.value)} placeholder="frontend" />
                <Button type="button" variant="outline" size="sm" onClick={() => set('slug', slugify(form.name))}>
                  {t('site.course.makeSlug')}
                </Button>
              </div>
            </Field>
            <Field label={t('site.field.category')}>
              <Select value={form.siteCategory ?? ''} onChange={(e) => set('siteCategory', e.target.value || null)}>
                <option value="">—</option>
                {SITE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {SITE_CATEGORY_LABELS[c][lang === 'ru' ? 'ru' : 'uz']}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('site.field.siteStatus')}>
              <Select value={form.siteStatus} onChange={(e) => set('siteStatus', e.target.value as Form['siteStatus'])}>
                {(['OPEN', 'SOON', 'CLOSED'] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`site.siteStatus.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-6">
            <Toggle checked={form.showOnSite} onChange={(v) => set('showOnSite', v)} label={t('site.course.showOnSite')} />
            <Toggle checked={form.hasCertificate} onChange={(v) => set('hasCertificate', v)} label={t('site.field.hasCertificate')} />
          </div>
          <Field label={t('site.field.shortDescription')} hint={t('site.course.shortHint')}>
            <Textarea rows={2} maxLength={400} value={form.shortDescription ?? ''} onChange={(e) => set('shortDescription', e.target.value)} />
          </Field>
          <Field label={t('site.field.fullDescription')} hint={t('site.markupHint')}>
            <Textarea rows={6} value={form.fullDescription ?? ''} onChange={(e) => set('fullDescription', e.target.value)} />
          </Field>
          <ImageField label={t('site.field.imageUrl')} value={form.imageUrl} onChange={(v) => set('imageUrl', v)} />
          <SectionTitle>{t('site.course.studySection')}</SectionTitle>
          <div className="grid gap-4 md:grid-cols-4">
            <Field label={t('site.field.durationWeeks')}>
              <Input type="number" min={0} value={form.durationWeeksText} onChange={(e) => set('durationWeeksText', e.target.value)} />
            </Field>
            <Field label={t('site.field.hoursPractical')}>
              <Input type="number" min={0} value={form.hoursPracticalText} onChange={(e) => set('hoursPracticalText', e.target.value)} />
            </Field>
            <Field label={t('site.field.hoursTheory')}>
              <Input type="number" min={0} value={form.hoursTheoryText} onChange={(e) => set('hoursTheoryText', e.target.value)} />
            </Field>
            <Field label={t('site.field.format')}>
              <Select value={form.format ?? ''} onChange={(e) => set('format', (e.target.value || null) as Form['format'])}>
                <option value="">—</option>
                {(['OFFLINE', 'ONLINE', 'HYBRID'] as const).map((f) => (
                  <option key={f} value={f}>
                    {t(`site.format.${f}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t('site.field.scheduleText')} hint={t('site.course.scheduleHint')}>
            <Input value={form.scheduleText ?? ''} onChange={(e) => set('scheduleText', e.target.value)} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.field.audience')} hint={t('site.listHint')}>
              <Textarea rows={4} value={form.audience ?? ''} onChange={(e) => set('audience', e.target.value)} />
            </Field>
            <Field label={t('site.field.outcomes')} hint={t('site.listHint')}>
              <Textarea rows={4} value={form.outcomes ?? ''} onChange={(e) => set('outcomes', e.target.value)} />
            </Field>
          </div>
        </Card>
      ) : null}

      {tab === 'price' ? (
        <Card className="space-y-4 p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.field.price')} hint={t('site.course.priceHint')}>
              <Input type="number" min={0} value={form.priceText} onChange={(e) => set('priceText', e.target.value)} />
            </Field>
            <Field label={t('site.course.monthlyPrice')}>
              <Input
                type="number"
                min={0}
                value={form.paymentOptions?.monthlyPrice?.toString() ?? ''}
                onChange={(e) => set('paymentOptions', { ...form.paymentOptions, monthlyPrice: numOrNull(e.target.value) })}
              />
            </Field>
          </div>
          <Toggle checked={form.showPrice} onChange={(v) => set('showPrice', v)} label={t('site.course.showPrice')} />
          <SectionTitle>{t('site.course.paymentOptions')}</SectionTitle>
          <div className="flex flex-wrap gap-6">
            {(['full', 'monthly', 'installments'] as const).map((k) => (
              <Toggle
                key={k}
                checked={Boolean(form.paymentOptions?.[k])}
                onChange={(v) => set('paymentOptions', { ...form.paymentOptions, [k]: v })}
                label={t(`site.course.pay.${k}`)}
              />
            ))}
          </div>
          <Field label={t('site.course.payNote')}>
            <Input value={form.paymentOptions?.note ?? ''} onChange={(e) => set('paymentOptions', { ...form.paymentOptions, note: e.target.value })} />
          </Field>
          <Field label={t('site.field.discountText')} hint={t('site.course.discountHint')}>
            <Input value={form.discountText ?? ''} onChange={(e) => set('discountText', e.target.value)} />
          </Field>
        </Card>
      ) : null}

      {tab === 'program' ? <ProgramTab course={data} canWrite={canWrite} onChanged={refetch} /> : null}
      {tab === 'mentors' ? <MentorsTab course={data} canWrite={canWrite} onChanged={refetch} /> : null}
      {tab === 'faq' ? <FaqTab course={data} canWrite={canWrite} onChanged={refetch} /> : null}

      {tab === 'seo' ? (
        <Card className="space-y-4 p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.field.seoTitle')} hint={t('site.seo.titleHint')}>
              <Input maxLength={160} value={form.seoTitle ?? ''} onChange={(e) => set('seoTitle', e.target.value)} />
            </Field>
            <Field label={t('site.field.sitePosition')} hint={t('site.course.positionHint')}>
              <Input type="number" min={0} value={String(form.sitePosition)} onChange={(e) => set('sitePosition', Number(e.target.value) || 0)} />
            </Field>
          </div>
          <Field label={t('site.field.seoDescription')} hint={t('site.seo.descHint')}>
            <Textarea rows={2} maxLength={320} value={form.seoDescription ?? ''} onChange={(e) => set('seoDescription', e.target.value)} />
          </Field>
          <ImageField label={t('site.field.ogImageUrl')} value={form.ogImageUrl} onChange={(v) => set('ogImageUrl', v)} hint={t('site.seo.ogHint')} />
          <Field label={t('site.field.legacyPaths')} hint={t('site.course.legacyHint')}>
            <Textarea rows={2} value={form.legacyText} onChange={(e) => set('legacyText', e.target.value)} placeholder="/frontend.html" />
          </Field>
          <SectionTitle>{t('site.tr.title')}</SectionTitle>
          <TranslationsEditor
            fields={TR_FIELDS(t)}
            base={{
              name: form.name,
              shortDescription: form.shortDescription,
              fullDescription: form.fullDescription,
              scheduleText: form.scheduleText,
              audience: form.audience,
              outcomes: form.outcomes,
              discountText: form.discountText,
              seoTitle: form.seoTitle,
              seoDescription: form.seoDescription,
            }}
            value={form.translations}
            onChange={(v) => set('translations', v)}
          />
        </Card>
      ) : null}

      {ownSave && canWrite ? (
        <div className="sticky bottom-0 mt-4 flex justify-end border-t border-gray-100 bg-gray-50/80 py-3 backdrop-blur">
          <Button onClick={save} loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── program (modules + topics) ───────────────────────────── */

function ProgramTab({ course, canWrite, onChanged }: { course: CourseSite; canWrite: boolean; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  // null = topics of the course itself (no module)
  const [scope, setScope] = useState<string | null>(course.modules[0]?.id ?? null);
  const topicsOf = useMemo(
    () => (moduleId: string | null) =>
      course.topics.filter((tp) => tp.moduleId === moduleId).map(({ title, details, translations }) => ({ title, details, translations })),
    [course.topics]
  );
  const [topics, setTopics] = useState<TopicRow[]>(topicsOf(scope));
  const [saving, setSaving] = useState(false);
  const [modForm, setModForm] = useState<Partial<ModuleRow> & { open: boolean }>({ open: false });
  const [delModule, setDelModule] = useState<ModuleRow | null>(null);

  useEffect(() => setTopics(topicsOf(scope)), [scope, topicsOf]);

  const saveTopics = async () => {
    setSaving(true);
    try {
      const res = await api.put(`/site/courses/${course.id}/topics`, {
        moduleId: scope,
        topics: topics.filter((tp) => tp.title.trim()).map((tp) => ({ title: tp.title.trim(), details: tp.details || null, translations: tp.translations ?? null })),
      });
      toast.success(tMsg(res.message));
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const saveModule = async () => {
    const body = {
      name: modForm.name ?? '',
      description: modForm.description ?? null,
      hoursPractical: modForm.hoursPractical ?? null,
      hoursTheory: modForm.hoursTheory ?? null,
      durationWeeks: modForm.durationWeeks ?? null,
      price: modForm.price ?? null,
      showPrice: Boolean(modForm.showPrice),
      translations: modForm.translations ?? null,
    };
    try {
      const res = modForm.id ? await api.patch(`/site/courses/modules/${modForm.id}`, body) : await api.post(`/site/courses/${course.id}/modules`, body);
      toast.success(tMsg(res.message));
      setModForm({ open: false });
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const removeModule = async () => {
    if (!delModule) return;
    try {
      await api.delete(`/site/courses/modules/${delModule.id}`);
      if (scope === delModule.id) setScope(null);
      setDelModule(null);
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <Card className="h-fit p-3">
        <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{t('site.program.modules')}</p>
        <ul className="space-y-1">
          {course.modules.map((m) => (
            <li key={m.id} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => setScope(m.id)}
                className={`flex-1 rounded-lg px-3 py-2 text-left text-sm ${scope === m.id ? 'bg-primary text-primary-fg' : 'hover:bg-gray-100'}`}
              >
                {m.name}
                <span className="ml-1 text-xs opacity-60">({course.topics.filter((tp) => tp.moduleId === m.id).length})</span>
              </button>
              {canWrite ? (
                <>
                  <button type="button" className="rounded p-1 text-gray-400 hover:text-gray-700" onClick={() => setModForm({ ...m, open: true })} aria-label="edit">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className="rounded p-1 text-gray-400 hover:text-red-600" onClick={() => setDelModule(m)} aria-label="delete">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : null}
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => setScope(null)}
              className={`w-full rounded-lg px-3 py-2 text-left text-sm ${scope === null ? 'bg-primary text-primary-fg' : 'hover:bg-gray-100'}`}
            >
              {course.modules.length ? t('site.program.noModule') : t('site.program.courseTopics')}
              <span className="ml-1 text-xs opacity-60">({course.topics.filter((tp) => tp.moduleId === null).length})</span>
            </button>
          </li>
        </ul>
        {canWrite ? (
          <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => setModForm({ open: true, showPrice: false })}>
            <Plus className="h-4 w-4" /> {t('site.program.addModule')}
          </Button>
        ) : null}
        <p className="mt-3 px-2 text-xs text-gray-400">{t('site.program.modulesHint')}</p>
      </Card>

      <Card className="p-5">
        <TopicsEditor value={topics} onChange={setTopics} />
        {canWrite ? (
          <div className="mt-4 flex justify-end">
            <Button onClick={saveTopics} loading={saving}>
              {t('site.program.saveTopics')}
            </Button>
          </div>
        ) : null}
      </Card>

      <Dialog
        open={modForm.open}
        onClose={() => setModForm({ open: false })}
        title={modForm.id ? t('site.program.editModule') : t('site.program.addModule')}
        width="max-w-2xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModForm({ open: false })}>
              {t('common.cancel')}
            </Button>
            <Button onClick={saveModule}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('site.field.name')} required>
            <Input value={modForm.name ?? ''} onChange={(e) => setModForm({ ...modForm, name: e.target.value })} />
          </Field>
          <Field label={t('site.field.shortDescription')}>
            <Textarea rows={3} value={modForm.description ?? ''} onChange={(e) => setModForm({ ...modForm, description: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Field label={t('site.field.durationWeeks')}>
              <Input type="number" min={0} value={modForm.durationWeeks ?? ''} onChange={(e) => setModForm({ ...modForm, durationWeeks: numOrNull(e.target.value) })} />
            </Field>
            <Field label={t('site.field.hoursPractical')}>
              <Input type="number" min={0} value={modForm.hoursPractical ?? ''} onChange={(e) => setModForm({ ...modForm, hoursPractical: numOrNull(e.target.value) })} />
            </Field>
            <Field label={t('site.field.hoursTheory')}>
              <Input type="number" min={0} value={modForm.hoursTheory ?? ''} onChange={(e) => setModForm({ ...modForm, hoursTheory: numOrNull(e.target.value) })} />
            </Field>
            <Field label={t('site.field.price')}>
              <Input type="number" min={0} value={modForm.price ?? ''} onChange={(e) => setModForm({ ...modForm, price: numOrNull(e.target.value) })} />
            </Field>
          </div>
          <Toggle checked={Boolean(modForm.showPrice)} onChange={(v) => setModForm({ ...modForm, showPrice: v })} label={t('site.course.showPrice')} />
          <TranslationsEditor
            fields={[
              { key: 'name', label: t('site.field.name') },
              { key: 'description', label: t('site.field.shortDescription'), multiline: true },
            ]}
            base={{ name: modForm.name, description: modForm.description }}
            value={modForm.translations ?? null}
            onChange={(v) => setModForm({ ...modForm, translations: v })}
          />
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(delModule)}
        onClose={() => setDelModule(null)}
        onConfirm={removeModule}
        title={t('site.program.deleteModule')}
        message={t('site.program.deleteModuleMsg', { name: delModule?.name ?? '' })}
      />
    </div>
  );
}

/* ───────────────────────────── mentors ───────────────────────────── */

interface MentorOption {
  id: string;
  fullName: string;
  title: string | null;
  photoUrl: string | null;
  showOnSite: boolean;
}

function MentorsTab({ course, canWrite, onChanged }: { course: CourseSite; canWrite: boolean; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data: all } = useApiQuery<MentorOption[]>('/site/mentors');
  const [selected, setSelected] = useState<string[]>(course.mentors.map((m) => m.id));
  const [saving, setSaving] = useState(false);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put(`/site/courses/${course.id}/mentors`, { mentorIds: selected });
      toast.success(tMsg(res.message));
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5">
      <p className="mb-4 text-sm text-gray-500">
        {t('site.course.mentorsHint')}{' '}
        <Link href="/site/mentors" className="font-medium text-brand-600 hover:underline">
          {t('site.nav.mentors')} →
        </Link>
      </p>
      {!all ? (
        <Skeleton className="h-32" />
      ) : all.length === 0 ? (
        <p className="text-sm text-gray-400">{t('site.mentors.empty')}</p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {all.map((m) => {
            const idx = selected.indexOf(m.id);
            return (
              <button
                key={m.id}
                type="button"
                disabled={!canWrite}
                onClick={() => toggle(m.id)}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left ${idx >= 0 ? 'border-brand-500 bg-brand-50' : 'border-gray-200 hover:bg-gray-50'}`}
              >
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${idx >= 0 ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-400'}`}>
                  {idx >= 0 ? idx + 1 : ''}
                </span>
                <span className="flex-1">
                  <span className="block text-sm font-medium text-gray-900">{m.fullName}</span>
                  <span className="block text-xs text-gray-500">{m.title ?? '—'}</span>
                </span>
                {!m.showOnSite ? <Badge>{t('site.course.hidden')}</Badge> : null}
              </button>
            );
          })}
        </div>
      )}
      {canWrite ? (
        <div className="mt-4 flex justify-end">
          <Button onClick={save} loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/* ───────────────────────────── course FAQ ───────────────────────────── */

function FaqTab({ course, canWrite, onChanged }: { course: CourseSite; canWrite: boolean; onChanged: () => void }) {
  const { t } = useI18n();
  const [edit, setEdit] = useState<Partial<FaqRow> | null>(null);
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{t('site.faq.courseHint')}</p>
        {canWrite ? (
          <Button size="sm" onClick={() => setEdit({ showOnSite: true })}>
            <Plus className="h-4 w-4" /> {t('site.faq.add')}
          </Button>
        ) : null}
      </div>
      {course.faqs.length === 0 ? (
        <p className="text-sm text-gray-400">{t('site.faq.empty')}</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {course.faqs.map((f) => (
            <li key={f.id} className="flex items-start gap-3 py-3">
              <div className="flex-1">
                <p className="text-sm font-medium text-gray-900">{f.question}</p>
                <p className="mt-0.5 line-clamp-2 text-sm text-gray-500">{f.answer}</p>
              </div>
              {!f.showOnSite ? <Badge>{t('site.course.hidden')}</Badge> : null}
              {canWrite ? (
                <Button variant="ghost" size="sm" onClick={() => setEdit(f)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <FaqDialog value={edit} courseId={course.id} onClose={() => setEdit(null)} onSaved={onChanged} />
    </Card>
  );
}
