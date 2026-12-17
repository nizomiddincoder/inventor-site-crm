'use client';

import { useEffect, useState } from 'react';
import { Check, Plus, Star, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { ImageField, TranslationsEditor, type Translations } from '@/components/site/site-ui';

type Status = 'PENDING' | 'APPROVED' | 'REJECTED';

interface Testimonial {
  id: string;
  authorName: string;
  courseId: string | null;
  course: { id: string; name: string } | null;
  student: { id: string; fullName: string } | null;
  text: string;
  rating: number | null;
  photoUrl: string | null;
  videoUrl: string | null;
  workplace: string | null;
  source: string;
  status: Status;
  position: number;
  translations: Translations;
}

const COLOR = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'gray' } as const;

export default function SiteTestimonialsPage() {
  const { t, tMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState<Status | 'ALL'>('ALL');
  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('status');
    if (s === 'PENDING' || s === 'APPROVED' || s === 'REJECTED') setStatus(s);
  }, []);
  const { data, loading, error, refetch } = useApiQuery<Testimonial[]>(`/site/testimonials${status === 'ALL' ? '' : `?status=${status}`}`);
  const [edit, setEdit] = useState<Partial<Testimonial> | null>(null);
  const canWrite = can('site.write');

  const setRowStatus = async (row: Testimonial, s: Status) => {
    try {
      const res = await api.patch(`/site/testimonials/${row.id}`, { status: s });
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div>
      <PageHeader
        title={t('site.testimonials.title')}
        description={t('site.testimonials.hint')}
        actions={
          canWrite ? (
            <Button onClick={() => setEdit({ status: 'APPROVED', rating: 5 })}>
              <Plus className="h-4 w-4" /> {t('site.testimonials.add')}
            </Button>
          ) : null
        }
      />
      <TabsList
        className="mb-4"
        active={status}
        onChange={(k) => setStatus(k as Status | 'ALL')}
        tabs={[
          { key: 'ALL', label: t('common.all') },
          { key: 'PENDING', label: t('site.review.PENDING') },
          { key: 'APPROVED', label: t('site.review.APPROVED') },
          { key: 'REJECTED', label: t('site.review.REJECTED') },
        ]}
      />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      {loading && !data ? (
        <Skeleton className="h-48" />
      ) : !data?.length ? (
        <Card>
          <EmptyState title={t('site.testimonials.empty')} />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((r) => (
            <Card key={r.id} className="flex flex-col gap-3 p-4">
              <div className="flex items-center gap-3">
                <Avatar name={r.authorName} src={r.photoUrl} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-gray-900">{r.authorName}</p>
                  <p className="truncate text-xs text-gray-500">{[r.course?.name, r.workplace].filter(Boolean).join(' · ') || '—'}</p>
                </div>
                {r.rating ? (
                  <span className="flex items-center gap-0.5 text-sm text-amber-500">
                    <Star className="h-4 w-4 fill-current" /> {r.rating}
                  </span>
                ) : null}
                <Badge color={COLOR[r.status]}>{t(`site.review.${r.status}`)}</Badge>
              </div>
              <p className="line-clamp-4 text-sm text-gray-700">{r.text}</p>
              <div className="mt-auto flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-400">{t(`site.testimonials.source.${r.source}`)}</span>
                {canWrite ? (
                  <div className="ml-auto flex gap-1.5">
                    {r.status !== 'APPROVED' ? (
                      <Button size="sm" variant="outline" onClick={() => setRowStatus(r, 'APPROVED')}>
                        <Check className="h-4 w-4" /> {t('site.approve')}
                      </Button>
                    ) : null}
                    {r.status !== 'REJECTED' ? (
                      <Button size="sm" variant="ghost" onClick={() => setRowStatus(r, 'REJECTED')}>
                        <X className="h-4 w-4" /> {t('site.reject')}
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>
                      {t('common.edit')}
                    </Button>
                  </div>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}
      <TestimonialDialog value={edit} onClose={() => setEdit(null)} onSaved={refetch} />
    </div>
  );
}

function TestimonialDialog({ value, onClose, onSaved }: { value: Partial<Testimonial> | null; onClose: () => void; onSaved: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data: courses } = useApiQuery<{ id: string; name: string }[]>(value ? '/site/courses' : null);
  const [form, setForm] = useState<Partial<Testimonial>>({});
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (value) setForm(value);
  }, [value]);

  const save = async () => {
    const body = {
      authorName: form.authorName ?? '',
      courseId: form.courseId || null,
      text: form.text ?? '',
      rating: form.rating ?? null,
      photoUrl: form.photoUrl ?? null,
      videoUrl: form.videoUrl || null,
      workplace: form.workplace ?? null,
      status: form.status ?? 'APPROVED',
      position: form.position ?? 0,
      translations: form.translations ?? null,
    };
    try {
      const res = form.id ? await api.patch(`/site/testimonials/${form.id}`, body) : await api.post('/site/testimonials', body);
      toast.success(tMsg(res.message));
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };
  const remove = async () => {
    if (!form.id) return;
    try {
      await api.delete(`/site/testimonials/${form.id}`);
      setConfirm(false);
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <>
      <Dialog
        open={Boolean(value)}
        onClose={onClose}
        title={form.id ? t('site.testimonials.edit') : t('site.testimonials.add')}
        width="max-w-2xl"
        footer={
          <>
            {form.id ? (
              <Button variant="danger" className="mr-auto" onClick={() => setConfirm(true)}>
                {t('common.delete')}
              </Button>
            ) : null}
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.testimonials.author')} required>
              <Input value={form.authorName ?? ''} onChange={(e) => setForm({ ...form, authorName: e.target.value })} />
            </Field>
            <Field label={t('site.testimonials.course')}>
              <Select value={form.courseId ?? ''} onChange={(e) => setForm({ ...form, courseId: e.target.value || null })}>
                <option value="">—</option>
                {(courses ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('site.testimonials.workplace')}>
              <Input value={form.workplace ?? ''} onChange={(e) => setForm({ ...form, workplace: e.target.value })} />
            </Field>
            <Field label={t('site.testimonials.rating')}>
              <Select value={form.rating ?? ''} onChange={(e) => setForm({ ...form, rating: e.target.value ? Number(e.target.value) : null })}>
                <option value="">—</option>
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {'★'.repeat(n)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t('site.testimonials.text')} required>
            <Textarea rows={5} value={form.text ?? ''} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          </Field>
          <ImageField label={t('site.testimonials.photo')} value={form.photoUrl} onChange={(v) => setForm({ ...form, photoUrl: v })} aspect="aspect-square" />
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.testimonials.video')} hint="YouTube / Instagram">
              <Input value={form.videoUrl ?? ''} placeholder="https://" onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} />
            </Field>
            <Field label={t('site.posts.col.status')}>
              <Select value={form.status ?? 'APPROVED'} onChange={(e) => setForm({ ...form, status: e.target.value as Status })}>
                {(['APPROVED', 'PENDING', 'REJECTED'] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`site.review.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <TranslationsEditor
            fields={[
              { key: 'text', label: t('site.testimonials.text'), multiline: true },
              { key: 'workplace', label: t('site.testimonials.workplace') },
            ]}
            base={{ text: form.text, workplace: form.workplace }}
            value={form.translations ?? null}
            onChange={(v) => setForm({ ...form, translations: v })}
          />
        </div>
      </Dialog>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={remove} title={t('common.delete')} message={t('site.confirmDelete')} />
    </>
  );
}
