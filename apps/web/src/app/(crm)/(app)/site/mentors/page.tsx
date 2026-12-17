'use client';

import { useEffect, useState } from 'react';
import { Link2, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { ImageField, SectionTitle, Toggle, TranslationsEditor, numOrNull, type Translations } from '@/components/site/site-ui';

interface Mentor {
  id: string;
  teacherId: string | null;
  teacher: { id: string; fullName: string; avatarUrl: string | null } | null;
  fullName: string;
  slug: string | null;
  photoUrl: string | null;
  title: string | null;
  experienceYears: number | null;
  bio: string | null;
  socials: Record<string, string> | null;
  showOnSite: boolean;
  position: number;
  translations: Translations;
  courses: { id: string; name: string }[];
}

interface TeacherOption {
  id: string;
  fullName: string;
  mentorId: string | null;
}

const SOCIALS = ['telegram', 'instagram', 'linkedin', 'github', 'website'] as const;

export default function SiteMentorsPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const { data, loading, error, refetch } = useApiQuery<Mentor[]>('/site/mentors');
  const [edit, setEdit] = useState<Partial<Mentor> | null>(null);

  // /site/mentors?edit=<id> (from the "not filled in" widget)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('edit');
    if (id && data) {
      const m = data.find((x) => x.id === id);
      if (m) setEdit(m);
    }
  }, [data]);

  return (
    <div>
      <PageHeader
        title={t('site.mentors.title')}
        description={t('site.mentors.hint')}
        actions={
          can('site.write') ? (
            <Button onClick={() => setEdit({ showOnSite: true, position: data?.length ?? 0 })}>
              <Plus className="h-4 w-4" /> {t('site.mentors.add')}
            </Button>
          ) : null
        }
      />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      {loading && !data ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : !data?.length ? (
        <Card>
          <EmptyState title={t('site.mentors.empty')} />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.map((m) => (
            <button key={m.id} type="button" onClick={() => setEdit(m)} className="text-left">
              <Card className="flex h-full gap-4 p-4 transition-shadow hover:shadow-md">
                <Avatar name={m.fullName} src={m.photoUrl} className="h-16 w-16 text-lg" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-gray-900">{m.fullName}</p>
                  <p className="text-sm text-gray-500">{m.title ?? '—'}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {m.showOnSite ? <Badge color="green">{t('site.course.onSite')}</Badge> : <Badge>{t('site.course.hidden')}</Badge>}
                    {m.teacher ? (
                      <Badge color="blue">
                        <Link2 className="mr-1 inline h-3 w-3" />
                        CRM
                      </Badge>
                    ) : (
                      <Badge color="amber">{t('site.mentors.notLinked')}</Badge>
                    )}
                  </div>
                  {m.courses.length ? <p className="mt-2 truncate text-xs text-gray-400">{m.courses.map((c) => c.name).join(', ')}</p> : null}
                </div>
              </Card>
            </button>
          ))}
        </div>
      )}
      <MentorDialog value={edit} onClose={() => setEdit(null)} onSaved={refetch} readOnly={!can('site.write')} />
    </div>
  );
}

function MentorDialog({ value, onClose, onSaved, readOnly }: { value: Partial<Mentor> | null; onClose: () => void; onSaved: () => void; readOnly: boolean }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data: teachers } = useApiQuery<TeacherOption[]>(value ? '/site/mentors/teachers' : null);
  const [form, setForm] = useState<Partial<Mentor>>({});
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (value) setForm({ ...value, socials: value.socials ?? {} });
  }, [value]);

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        fullName: form.fullName ?? '',
        teacherId: form.teacherId || null,
        slug: form.slug?.trim() || null,
        photoUrl: form.photoUrl ?? null,
        title: form.title ?? null,
        experienceYears: form.experienceYears ?? null,
        bio: form.bio ?? null,
        socials: form.socials ?? {},
        showOnSite: form.showOnSite ?? false,
        position: form.position ?? 0,
        translations: form.translations ?? null,
      };
      const res = form.id ? await api.patch(`/site/mentors/${form.id}`, body) : await api.post('/site/mentors', body);
      toast.success(tMsg(res.message));
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!form.id) return;
    try {
      await api.delete(`/site/mentors/${form.id}`);
      setConfirm(false);
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const freeTeachers = (teachers ?? []).filter((tc) => !tc.mentorId || tc.mentorId === form.id);

  return (
    <>
      <Dialog
        open={Boolean(value)}
        onClose={onClose}
        title={form.id ? form.fullName ?? '' : t('site.mentors.add')}
        width="max-w-2xl"
        footer={
          readOnly ? (
            <Button variant="outline" onClick={onClose}>
              {t('common.close')}
            </Button>
          ) : (
            <>
              {form.id ? (
                <Button variant="danger" className="mr-auto" onClick={() => setConfirm(true)}>
                  {t('common.delete')}
                </Button>
              ) : null}
              <Button variant="outline" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button onClick={save} loading={saving}>
                {t('common.save')}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.mentors.fullName')} required>
              <Input value={form.fullName ?? ''} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label={t('site.mentors.teacher')} hint={t('site.mentors.teacherHint')}>
              <Select value={form.teacherId ?? ''} onChange={(e) => setForm({ ...form, teacherId: e.target.value || null })}>
                <option value="">{t('site.mentors.noTeacher')}</option>
                {freeTeachers.map((tc) => (
                  <option key={tc.id} value={tc.id}>
                    {tc.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('site.mentors.position')}>
              <Input value={form.title ?? ''} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Senior Frontend Developer" />
            </Field>
            <Field label={t('site.mentors.experience')}>
              <Input type="number" min={0} value={form.experienceYears ?? ''} onChange={(e) => setForm({ ...form, experienceYears: numOrNull(e.target.value) })} />
            </Field>
          </div>
          <ImageField label={t('site.mentors.photo')} value={form.photoUrl} onChange={(v) => setForm({ ...form, photoUrl: v })} aspect="aspect-square" />
          <Field label={t('site.mentors.bio')} hint={t('site.markupHint')}>
            <Textarea rows={5} value={form.bio ?? ''} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </Field>
          <SectionTitle>{t('site.mentors.socials')}</SectionTitle>
          <div className="grid gap-3 md:grid-cols-2">
            {SOCIALS.map((s) => (
              <Field key={s} label={s[0]!.toUpperCase() + s.slice(1)}>
                <Input
                  value={form.socials?.[s] ?? ''}
                  placeholder="https://"
                  onChange={(e) => setForm({ ...form, socials: { ...(form.socials ?? {}), [s]: e.target.value } })}
                />
              </Field>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-6">
            <Toggle checked={form.showOnSite ?? false} onChange={(v) => setForm({ ...form, showOnSite: v })} label={t('site.showOnSite')} />
            <Field label={t('site.field.sitePosition')} className="w-32">
              <Input type="number" min={0} value={form.position ?? 0} onChange={(e) => setForm({ ...form, position: Number(e.target.value) || 0 })} />
            </Field>
            <Field label={t('site.field.slug')} className="flex-1">
              <Input value={form.slug ?? ''} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder={t('site.auto')} />
            </Field>
          </div>
          <SectionTitle>{t('site.tr.title')}</SectionTitle>
          <TranslationsEditor
            fields={[
              { key: 'fullName', label: t('site.mentors.fullName') },
              { key: 'title', label: t('site.mentors.position') },
              { key: 'bio', label: t('site.mentors.bio'), multiline: true },
            ]}
            base={{ fullName: form.fullName, title: form.title, bio: form.bio }}
            value={form.translations ?? null}
            onChange={(v) => setForm({ ...form, translations: v })}
          />
        </div>
      </Dialog>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={remove} title={t('common.delete')} message={t('site.confirmDelete')} />
    </>
  );
}
