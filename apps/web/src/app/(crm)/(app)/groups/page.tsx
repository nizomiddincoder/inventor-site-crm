'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus } from 'lucide-react';
import type { GroupStatus } from '@edu-crm/shared';
import { GroupStatus as GroupStatusEnum, WEEKDAYS, formatDate, groupColorOf, timeToMinutes, isValidTimeString } from '@edu-crm/shared';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, TableSkeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { useBranch } from '@/lib/branch';
import { BranchSelectField } from '@/components/branch-select';
import { GroupColorField, GroupDot } from '@/components/group-color';

interface GroupRow {
  id: string;
  name: string;
  color?: string | null;
  courseId: string;
  course?: { id: string; name: string } | null;
  teacher?: { id: string; fullName: string } | null;
  room?: { id: string; name: string } | null;
  branchId?: string | null;
  days: number[];
  startTime: string;
  endTime: string;
  startDate: string;
  status: GroupStatus;
  maxStudents?: number | null;
  studentsCount: number;
}

export default function GroupsPage() {
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const { branchId: currentBranch } = useBranch();
  const toast = useToast();
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<GroupRow | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    courseId: '',
    teacherId: '',
    roomId: '',
    startDate: '',
    days: [1, 3, 5] as number[],
    startTime: '18:00',
    endTime: '19:20',
    maxStudents: '16',
    branchId: currentBranch ?? '',
    color: '',
  });

  const query = `/groups?page=${page}&limit=15` + (debounced ? `&q=${encodeURIComponent(debounced)}` : '') + (status ? `&status=${status}` : '');
  const { data, meta, loading, error, refetch } = useApiQuery<GroupRow[]>(query, [query]);
  const courses = useApiQuery<{ id: string; name: string }[]>('/courses?limit=100');
  const teachers = useApiQuery<{ id: string; fullName: string }[]>('/teachers?limit=100');
  const rooms = useApiQuery<{ id: string; name: string }[]>('/rooms');

  const canWrite = can('groups.write');

  const dayLabel = (d: number) => {
    const map: Record<number, string> = { 1: 'schedule.days.mon', 2: 'schedule.days.tue', 3: 'schedule.days.wed', 4: 'schedule.days.thu', 5: 'schedule.days.fri', 6: 'schedule.days.sat', 0: 'schedule.days.sun' };
    return t(map[d] ?? String(d));
  };
  const daysLabel = (days: number[]) => days.map(dayLabel).join(', ');

  const openDialog = (group?: GroupRow) => {
    if (group) {
      setEditing(group);
      setForm({
        name: group.name,
        courseId: group.courseId,
        teacherId: group.teacher?.id ?? '',
        roomId: group.room?.id ?? '',
        startDate: formatDate(group.startDate).split('.').reverse().join('-'),
        days: group.days,
        startTime: group.startTime,
        endTime: group.endTime,
        maxStudents: group.maxStudents ? String(group.maxStudents) : '16',
        branchId: group.branchId ?? '',
        color: groupColorOf(group),
      });
    } else {
      setEditing(null);
      setForm({ name: '', courseId: '', teacherId: '', roomId: '', startDate: '', days: [1, 3, 5], startTime: '18:00', endTime: '19:20', maxStudents: '16', branchId: currentBranch ?? '', color: '' });
    }
    setDialogOpen(true);
  };

  const toggleDay = (day: number) => {
    setForm((f) => ({
      ...f,
      days: f.days.includes(day) ? f.days.filter((d) => d !== day) : [...f.days, day].sort(),
    }));
  };

  const submit = async () => {
    if (!form.name.trim() || !form.courseId || !form.startDate || !form.days.length) {
      toast.error(t('common.required'), `${t('groups.form.name')}, ${t('nav.courses')}, ${t('groups.form.startDate')}, ${t('groups.form.days')}`);
      return;
    }
    if (!isValidTimeString(form.startTime) || !isValidTimeString(form.endTime) || timeToMinutes(form.endTime) <= timeToMinutes(form.startTime)) {
      toast.error(t('common.required'), t('groups.form.endTime'));
      return;
    }
    setSaving(true);
    const body = {
      name: form.name.trim(),
      courseId: form.courseId,
      teacherId: form.teacherId || null,
      roomId: form.roomId || null,
      startDate: new Date(form.startDate).toISOString(),
      days: form.days,
      startTime: form.startTime,
      endTime: form.endTime,
      maxStudents: form.maxStudents ? Number(form.maxStudents) : null,
      branchId: form.branchId || null,
      ...(form.color ? { color: form.color } : {}),
    };
    try {
      if (editing) {
        const res = await api.patch(`/groups/${editing.id}`, body);
        toast.success(tMsg(res.message));
      } else {
        const res = await api.post('/groups', body);
        toast.success(tMsg(res.message), t('groups.createdHint'));
      }
      setDialogOpen(false);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('groups.title')}
        description={t('groups.subtitle')}
        actions={canWrite ? <Button onClick={() => openDialog()}><Plus className="h-4 w-4" /> {t('groups.add')}</Button> : undefined}
      >
          <div className="w-64">
            <Input placeholder={t('groups.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-40">
            <option value="">{t('leads.allStatuses')}</option>
            {Object.values(GroupStatusEnum).map((v) => <option key={v} value={v}>{tEnum('groupStatus', v)}</option>)}
          </Select>
      </PageHeader>

      <Card>
        {loading && !data ? (
          <TableSkeleton rows={6} cols={7} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('groups.empty')} description={t('groups.emptyHint')} action={canWrite ? <Button onClick={() => openDialog()}><Plus className="h-4 w-4" /> {t('groups.add')}</Button> : undefined} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('groups.col.group')}</Th>
                  <Th>{t('groups.col.course')}</Th>
                  <Th>{t('groups.col.teacher')}</Th>
                  <Th>{t('groups.col.schedule')}</Th>
                  <Th align="center">{t('groups.col.students')}</Th>
                  <Th>{t('groups.col.status')}</Th>
                  {canWrite ? <Th align="center">{t('common.actions')}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((g) => (
                  <Tr key={g.id}>
                    <Td>
                      <Link href={`/groups/${g.id}`} className="inline-flex items-center gap-2 font-medium text-gray-900 hover:text-brand-600">
                        <GroupDot group={g} className="h-3 w-3" /> {g.name}
                      </Link>
                      <span className="block text-xs text-gray-400">{t('groups.from')} {formatDate(g.startDate)} · {g.room?.name ?? t('groups.noRoom')}</span>
                    </Td>
                    <Td>{g.course?.name ?? '—'}</Td>
                    <Td>{g.teacher?.fullName ?? '—'}</Td>
                    <Td className="text-gray-500">{daysLabel(g.days)} · {g.startTime}–{g.endTime}</Td>
                    <Td align="center">
                      <span className={g.maxStudents && g.studentsCount >= g.maxStudents ? 'font-semibold text-amber-600' : ''}>
                        {g.studentsCount}{g.maxStudents ? `/${g.maxStudents}` : ''}
                      </span>
                    </Td>
                    <Td>
                      <Badge color={STATUS_BADGE_COLORS[g.status]}>{tEnum('groupStatus', g.status)}</Badge>
                    </Td>
                    {canWrite ? (
                      <Td align="center">
                        <button
                          onClick={() => openDialog(g)}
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
        title={editing ? t('groups.form.edit') : t('groups.form.new')}
        width="max-w-2xl"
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
            <Field label={t('groups.form.name')} required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('groups.form.namePh')} />
            </Field>
            <Field label={t('nav.courses')} required>
              <Select value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })}>
                <option value="">{t('schedule.dialog.selectGroup')}</option>
                {(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label={t('groups.form.teacher')}>
              <Select value={form.teacherId} onChange={(e) => setForm({ ...form, teacherId: e.target.value })}>
                <option value="">—</option>
                {(teachers.data ?? []).map((tt) => <option key={tt.id} value={tt.id}>{tt.fullName}</option>)}
              </Select>
            </Field>
            <Field label={t('groups.form.room')}>
              <Select value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
                <option value="">—</option>
                {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </Field>
            <Field label={t('groups.form.maxStudents')}>
              <Input type="number" min={1} value={form.maxStudents} onChange={(e) => setForm({ ...form, maxStudents: e.target.value })} />
            </Field>
          </div>
          <BranchSelectField value={form.branchId} onChange={(id) => setForm({ ...form, branchId: id })} />
          <GroupColorField value={form.color} onChange={(color) => setForm({ ...form, color })} allowAuto={!editing} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label={t('groups.form.startDate')} required>
              <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </Field>
            <Field label={t('groups.form.startTime')} required>
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            </Field>
            <Field label={t('groups.form.endTime')} required>
              <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
            </Field>
          </div>
          <Field label={t('groups.form.days')} required>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((w) => (
                <button
                  key={w.value}
                  type="button"
                  onClick={() => toggleDay(w.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    form.days.includes(w.value) ? 'bg-primary text-primary-fg' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {dayLabel(w.value)}
                </button>
              ))}
            </div>
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
