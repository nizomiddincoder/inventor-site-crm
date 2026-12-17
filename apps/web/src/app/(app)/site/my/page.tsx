'use client';

import { useEffect, useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { ImageField, SectionTitle, TopicsEditor, TranslationsEditor, numOrNull, type TopicRow, type Translations } from '@/components/site/site-ui';

interface Me {
  teacher: { id: string; fullName: string; avatarUrl: string | null } | null;
  mentor: {
    photoUrl: string | null;
    title: string | null;
    experienceYears: number | null;
    bio: string | null;
    socials: Record<string, string> | null;
    translations: Translations;
    showOnSite: boolean;
  } | null;
  courses: {
    id: string;
    name: string;
    modules: { id: string; name: string }[];
    topics: (TopicRow & { id: string; moduleId: string | null })[];
  }[];
  revisions: { id: string; entityType: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; reviewNote: string | null; createdAt: string }[];
}

interface ProfileForm {
  photoUrl: string | null;
  title: string;
  experienceYears: number | null;
  bio: string;
  socials: Record<string, string>;
  translations: Translations;
}

const SOCIALS = ['telegram', 'instagram', 'linkedin', 'github', 'website'] as const;
const COLOR = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' } as const;

/** Teacher's own page: propose changes to the mentor profile and course curricula. */
export default function MySitePage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<Me>('/site/me');
  const [tab, setTab] = useState('profile');
  const [form, setForm] = useState<ProfileForm>({ photoUrl: null, title: '', experienceYears: null, bio: '', socials: {}, translations: null });
  const [courseId, setCourseId] = useState('');
  const [moduleId, setModuleId] = useState<string | null>(null);
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!data) return;
    const m = data.mentor;
    setForm({
      photoUrl: m?.photoUrl ?? data.teacher?.avatarUrl ?? null,
      title: m?.title ?? '',
      experienceYears: m?.experienceYears ?? null,
      bio: m?.bio ?? '',
      socials: m?.socials ?? {},
      translations: m?.translations ?? null,
    });
    if (!courseId && data.courses[0]) {
      setCourseId(data.courses[0].id);
      setModuleId(data.courses[0].modules[0]?.id ?? null);
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const course = useMemo(() => data?.courses.find((c) => c.id === courseId), [data, courseId]);
  useEffect(() => {
    setTopics((course?.topics ?? []).filter((tp) => tp.moduleId === moduleId).map(({ title, details, translations }) => ({ title, details, translations })));
  }, [course, moduleId]);

  const submit = async (body: unknown) => {
    setSending(true);
    try {
      const res = await api.post('/site/me/revisions', body);
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSending(false);
    }
  };

  if (loading && !data) return <Skeleton className="h-96" />;
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const pending = data.revisions.filter((r) => r.status === 'PENDING');

  return (
    <div>
      <PageHeader title={t('site.my.title')} description={t('site.my.hint')} />
      {pending.length ? <Card className="mb-4 border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t('site.my.pending', { n: pending.length })}</Card> : null}
      <TabsList
        className="mb-4"
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'profile', label: t('site.my.profile') },
          { key: 'program', label: t('site.my.program') },
          { key: 'history', label: t('site.my.history') },
        ]}
      />

      {tab === 'profile' ? (
        <Card className="space-y-4 p-5">
          {data.mentor && !data.mentor.showOnSite ? <p className="text-sm text-gray-500">{t('site.my.hiddenNote')}</p> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.mentors.position')}>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label={t('site.mentors.experience')}>
              <Input type="number" min={0} value={form.experienceYears ?? ''} onChange={(e) => setForm({ ...form, experienceYears: numOrNull(e.target.value) })} />
            </Field>
          </div>
          <ImageField label={t('site.mentors.photo')} value={form.photoUrl} onChange={(v) => setForm({ ...form, photoUrl: v })} aspect="aspect-square" />
          <Field label={t('site.mentors.bio')} hint={t('site.markupHint')}>
            <Textarea rows={6} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </Field>
          <SectionTitle>{t('site.mentors.socials')}</SectionTitle>
          <div className="grid gap-3 md:grid-cols-2">
            {SOCIALS.map((s) => (
              <Field key={s} label={s[0]!.toUpperCase() + s.slice(1)}>
                <Input value={form.socials[s] ?? ''} placeholder="https://" onChange={(e) => setForm({ ...form, socials: { ...form.socials, [s]: e.target.value } })} />
              </Field>
            ))}
          </div>
          <SectionTitle>{t('site.tr.title')}</SectionTitle>
          <TranslationsEditor
            fields={[
              { key: 'title', label: t('site.mentors.position') },
              { key: 'bio', label: t('site.mentors.bio'), multiline: true },
            ]}
            base={{ title: form.title, bio: form.bio }}
            value={form.translations}
            onChange={(v) => setForm({ ...form, translations: v })}
          />
          <div className="flex justify-end">
            <Button
              loading={sending}
              onClick={() =>
                submit({
                  entityType: 'MENTOR_PROFILE',
                  payload: { ...form, title: form.title || null, bio: form.bio || null },
                })
              }
            >
              <Send className="h-4 w-4" /> {t('site.my.send')}
            </Button>
          </div>
        </Card>
      ) : null}

      {tab === 'program' ? (
        data.courses.length === 0 ? (
          <Card>
            <EmptyState title={t('site.my.noCourses')} />
          </Card>
        ) : (
          <Card className="space-y-4 p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t('site.testimonials.course')}>
                <Select
                  value={courseId}
                  onChange={(e) => {
                    setCourseId(e.target.value);
                    setModuleId(data.courses.find((c) => c.id === e.target.value)?.modules[0]?.id ?? null);
                  }}
                >
                  {data.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {course?.modules.length ? (
                <Field label={t('site.program.module')}>
                  <Select value={moduleId ?? ''} onChange={(e) => setModuleId(e.target.value || null)}>
                    {course.modules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                    <option value="">{t('site.program.noModule')}</option>
                  </Select>
                </Field>
              ) : null}
            </div>
            <TopicsEditor value={topics} onChange={setTopics} />
            <div className="flex justify-end">
              <Button
                loading={sending}
                onClick={() =>
                  submit({
                    entityType: 'COURSE_CURRICULUM',
                    entityId: courseId,
                    payload: {
                      moduleId,
                      topics: topics.filter((tp) => tp.title.trim()).map((tp) => ({ title: tp.title.trim(), details: tp.details || null, translations: tp.translations ?? null })),
                    },
                  })
                }
              >
                <Send className="h-4 w-4" /> {t('site.my.send')}
              </Button>
            </div>
          </Card>
        )
      ) : null}

      {tab === 'history' ? (
        <Card>
          {data.revisions.length === 0 ? (
            <EmptyState title={t('site.my.noHistory')} />
          ) : (
            <ul className="divide-y divide-gray-100">
              {data.revisions.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <span className="font-medium text-gray-900">{t(`site.approvals.type.${r.entityType}`)}</span>
                  <span className="text-gray-400">{formatDate(r.createdAt)}</span>
                  {r.reviewNote ? <span className="text-gray-500">💬 {r.reviewNote}</span> : null}
                  <Badge color={COLOR[r.status]} className="ml-auto">
                    {t(`site.review.${r.status}`)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </div>
  );
}
