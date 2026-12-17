'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus } from 'lucide-react';
import { CourseStatus, CourseStatus as CourseStatusEnum } from '@edu-crm/shared';
import { formatCurrency } from '@edu-crm/shared';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, TableSkeleton, Textarea } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';
import { STATUS_BADGE_COLORS } from '@/lib/constants';

interface CourseRow {
  id: string;
  name: string;
  category?: string | null;
  description?: string | null;
  price: number;
  durationMonths?: number | null;
  lessonsCount?: number | null;
  lessonDuration?: number | null;
  status: CourseStatus;
  groupsCount: number;
  studentsCount: number;
}

export default function CoursesPage() {
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CourseRow | null>(null);
  const [form, setForm] = useState({ name: '', category: '', description: '', price: '', durationMonths: '', lessonsCount: '', lessonDuration: '' });
  const [saving, setSaving] = useState(false);

  const query = `/courses?page=${page}&limit=15` + (debounced ? `&q=${encodeURIComponent(debounced)}` : '') + (status ? `&status=${status}` : '');
  const { data, meta, loading, error, refetch } = useApiQuery<CourseRow[]>(query, [query]);
  const canWrite = can('courses.write');

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', category: '', description: '', price: '', durationMonths: '', lessonsCount: '', lessonDuration: '' });
    setDialogOpen(true);
  };
  const openEdit = (c: CourseRow) => {
    setEditing(c);
    setForm({
      name: c.name,
      category: c.category ?? '',
      description: c.description ?? '',
      price: String(c.price),
      durationMonths: c.durationMonths ? String(c.durationMonths) : '',
      lessonsCount: c.lessonsCount ? String(c.lessonsCount) : '',
      lessonDuration: c.lessonDuration ? String(c.lessonDuration) : '',
    });
    setDialogOpen(true);
  };

  const submit = async () => {
    if (!form.name.trim() || !form.price) {
      toast.error(t('common.required'), `${t('courses.form.name')} & ${t('courses.form.price')}`);
      return;
    }
    setSaving(true);
    const body = {
      name: form.name.trim(),
      category: form.category || null,
      description: form.description || null,
      price: Number(form.price),
      durationMonths: form.durationMonths ? Number(form.durationMonths) : null,
      lessonsCount: form.lessonsCount ? Number(form.lessonsCount) : null,
      lessonDuration: form.lessonDuration ? Number(form.lessonDuration) : null,
      status: editing?.status,
    };
    try {
      if (editing) {
        const res = await api.patch(`/courses/${editing.id}`, body);
        toast.success(tMsg(res.message));
      } else {
        const res = await api.post('/courses', body);
        toast.success(tMsg(res.message));
      }
      setDialogOpen(false);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (c: CourseRow) => {
    try {
      await api.patch(`/courses/${c.id}`, { status: c.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' });
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div>
      <PageHeader
        title={t('courses.title')}
        description={t('courses.subtitle')}
        actions={canWrite ? <Button onClick={openCreate}><Plus className="h-4 w-4" /> {t('courses.add')}</Button> : undefined}
      >
          <div className="w-64">
            <Input placeholder={t('courses.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-40">
            <option value="">{t('common.all')}</option>
            {Object.values(CourseStatusEnum).map((v) => (
              <option key={v} value={v}>{tEnum('courseStatus', v)}</option>
            ))}
          </Select>
      </PageHeader>

      <Card>
        {loading && !data ? (
          <TableSkeleton rows={6} cols={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('courses.empty')} description={t('courses.emptyHint')} action={canWrite ? <Button onClick={openCreate}><Plus className="h-4 w-4" /> {t('courses.add')}</Button> : undefined} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('courses.col.course')}</Th>
                  <Th>{t('courses.col.price')}</Th>
                  <Th>{t('courses.col.duration')}</Th>
                  <Th align="center">{t('courses.col.groups')}</Th>
                  <Th align="center">{t('courses.col.students')}</Th>
                  <Th>{t('courses.col.status')}</Th>
                  {canWrite ? <Th align="center">{t('common.actions')}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((c) => (
                  <Tr key={c.id}>
                    <Td>
                      <Link href={`/courses/${c.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                        {c.name}
                      </Link>
                      {c.category ? <span className="block text-xs text-gray-400">{c.category}</span> : null}
                    </Td>
                    <Td className="whitespace-nowrap font-medium">{formatCurrency(c.price)}</Td>
                    <Td className="text-gray-500">
                      {[c.durationMonths ? `${c.durationMonths} ${t('courses.months')}` : null, c.lessonsCount ? `${c.lessonsCount} ${t('courses.lessons')}` : null].filter(Boolean).join(' · ') || '—'}
                    </Td>
                    <Td align="center">{c.groupsCount}</Td>
                    <Td align="center">{c.studentsCount}</Td>
                    <Td>
                      <button onClick={() => canWrite && void toggleStatus(c)} disabled={!canWrite} title={canWrite ? t('courses.toggleHint') : undefined}>
                        <Badge color={STATUS_BADGE_COLORS[c.status]}>{tEnum('courseStatus', c.status)}</Badge>
                      </button>
                    </Td>
                    {canWrite ? (
                      <Td align="center">
                        <button
                          onClick={() => openEdit(c)}
                          title={t('common.edit')}
                          className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-brand-50 hover:text-brand-600"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? t('courses.form.edit') : t('courses.form.new')}
        footer={
          <>
            <button onClick={() => setDialogOpen(false)} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{t('common.cancel')}</button>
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
