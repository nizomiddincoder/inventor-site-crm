'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Globe, Pencil } from 'lucide-react';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, ButtonLink, Card, CardHeader, ErrorState, Field, Input, Skeleton, Textarea } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { GroupDot } from '@/components/group-color';

interface CourseDetail {
  id: string;
  name: string;
  category?: string | null;
  description?: string | null;
  price: number;
  durationMonths?: number | null;
  lessonsCount?: number | null;
  lessonDuration?: number | null;
  status: string;
  studentsCount: number;
  revenue: number;
  groups: {
    id: string;
    name: string;
    status: string;
    startTime: string;
    endTime: string;
    teacher?: { fullName: string } | null;
    studentsCount: number;
  }[];
}

export default function CourseDetailPage() {
  const params = useParams<{ id: string }>();
  const { t, tEnum, tMsg } = useI18n();
  const { can, hasFeature } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<CourseDetail>(`/courses/${params.id}`);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', category: '', description: '', price: '', durationMonths: '', lessonsCount: '', lessonDuration: '' });

  const openEdit = () => {
    if (!data) return;
    setForm({
      name: data.name,
      category: data.category ?? '',
      description: data.description ?? '',
      price: String(data.price),
      durationMonths: data.durationMonths ? String(data.durationMonths) : '',
      lessonsCount: data.lessonsCount ? String(data.lessonsCount) : '',
      lessonDuration: data.lessonDuration ? String(data.lessonDuration) : '',
    });
    setEditOpen(true);
  };

  const submit = async () => {
    if (!data) return;
    if (!form.name.trim() || !form.price) {
      toast.error(t('common.required'), `${t('courses.form.name')} & ${t('courses.form.price')}`);
      return;
    }
    setSaving(true);
    try {
      const res = await api.patch(`/courses/${params.id}`, {
        name: form.name.trim(),
        category: form.category || null,
        description: form.description || null,
        price: Number(form.price),
        durationMonths: form.durationMonths ? Number(form.durationMonths) : null,
        lessonsCount: form.lessonsCount ? Number(form.lessonsCount) : null,
        lessonDuration: form.lessonDuration ? Number(form.lessonDuration) : null,
        status: data.status,
      });
      toast.success(tMsg(res.message));
      setEditOpen(false);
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
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  return (
    <div>
      <Link href="/courses" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('courses.back')}
      </Link>

      <PageHeader
        title={data.name}
        description={data.description ?? data.category ?? undefined}
        actions={
          <div className="flex items-center gap-2">
            <Badge color={STATUS_BADGE_COLORS[data.status]}>{tEnum('courseStatus', data.status)}</Badge>
            {can('site.read') && hasFeature('website') ? (
              <ButtonLink href={`/site/courses/${data.id}`} variant="outline">
                <Globe className="h-4 w-4" /> {t('site.course.siteTab')}
              </ButtonLink>
            ) : null}
            {can('courses.write') ? (
              <Button variant="outline" onClick={openEdit}>
                <Pencil className="h-4 w-4" /> {t('common.edit')}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('courses.detail.price')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{formatCurrency(data.price)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('courses.detail.activeStudents')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{data.studentsCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('courses.detail.revenue')}</p>
          <p className="mt-1 text-lg font-bold text-brand-600">{formatCurrency(data.revenue)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('courses.detail.duration')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">
            {[data.durationMonths ? `${data.durationMonths} ${t('courses.months')}` : null, data.lessonsCount ? `${data.lessonsCount} ${t('courses.lessons')}` : null].filter(Boolean).join(' · ') || '—'}
          </p>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title={t('courses.detail.groups')} subtitle={t('courses.detail.groupsHint', { n: data.groups.length })} />
        {data.groups.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-gray-400">{t('courses.detail.noGroups')}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {data.groups.map((g) => (
              <li key={g.id}>
                <Link href={`/groups/${g.id}`} className="flex flex-wrap items-center gap-4 px-5 py-3.5 hover:bg-gray-50">
                  <div className="min-w-[160px] flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium text-gray-900"><GroupDot group={g} /> {g.name}</p>
                    <p className="text-xs text-gray-500">{g.teacher?.fullName ?? '—'}</p>
                  </div>
                  <span className="text-xs text-gray-500">{g.startTime}–{g.endTime}</span>
                  <span className="text-xs text-gray-500">{g.studentsCount} {t('courses.detail.students')}</span>
                  <Badge color={STATUS_BADGE_COLORS[g.status]}>{tEnum('groupStatus', g.status)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="mt-4 text-xs text-gray-400">{formatDate(new Date())}</p>

      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('courses.form.edit')}
        footer={
          <>
            <button onClick={() => setEditOpen(false)} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{t('common.cancel')}</button>
            <button onClick={submit} disabled={saving} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60">
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('courses.form.name')} required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('courses.form.namePh')} />
            </Field>
            <Field label={t('courses.form.category')}>
              <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder={t('courses.form.categoryPh')} />
            </Field>
          </div>
          <Field label={t('courses.form.price')} required hint={t('courses.form.priceHint')}>
            <Input type="number" min={0} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label={t('courses.form.duration')}>
              <Input type="number" min={0} value={form.durationMonths} onChange={(e) => setForm({ ...form, durationMonths: e.target.value })} />
            </Field>
            <Field label={t('courses.form.lessonsCount')}>
              <Input type="number" min={0} value={form.lessonsCount} onChange={(e) => setForm({ ...form, lessonsCount: e.target.value })} />
            </Field>
            <Field label={t('courses.form.lessonDuration')}>
              <Input type="number" min={0} value={form.lessonDuration} onChange={(e) => setForm({ ...form, lessonDuration: e.target.value })} />
            </Field>
          </div>
          <Field label={t('courses.form.description')}>
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
