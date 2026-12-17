'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Pencil, Zap } from 'lucide-react';
import { ArrowRightLeft } from 'lucide-react';
import { TransferDialog, type Transfer } from '@/components/students/transfer-dialog';
import type { GroupStatus } from '@edu-crm/shared';
import { WEEKDAYS, formatCurrency, formatDate, groupColorOf, isValidTimeString, timeToMinutes } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { GroupColorField, GroupDot } from '@/components/group-color';

interface GroupDetail {
  id: string;
  name: string;
  color?: string | null;
  days: number[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate?: string | null;
  maxStudents?: number | null;
  status: GroupStatus;
  course?: { id: string; name: string } | null;
  teacher?: { id: string; fullName: string } | null;
  room?: { id: string; name: string } | null;
  studentsCount: number;
  /** While the group is being collected: how many trial lessons it has held. */
  trialHeld?: number | null;
  enrollments: {
    id: string;
    trial?: boolean;
    student: { id: string; fullName: string; phone: string; status: string };
  }[];
  upcomingLessons: { id: string; date: string; startTime: string; endTime: string; status: string }[];
  stats: {
    attendancePercentage: number;
    revenue: number;
    totalPrice: number;
    totalPaid: number;
    debt: number;
  };
}

export default function GroupDetailPage({ params }: { params: { id: string } }) {
  const { id } = params;
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<GroupDetail>(`/groups/${id}`);
  const [move, setMove] = useState<Transfer | null>(null);
  const [generating, setGenerating] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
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
    color: '',
  });
  const canEdit = can('groups.write');
  const courses = useApiQuery<{ id: string; name: string }[]>(editOpen ? '/courses?limit=100' : null);
  const teachers = useApiQuery<{ id: string; fullName: string }[]>(editOpen ? '/teachers?limit=100' : null);
  const rooms = useApiQuery<{ id: string; name: string }[]>(editOpen ? '/rooms' : null);

  const dayLabel = (d: number) => {
    const map: Record<number, string> = { 1: 'schedule.days.mon', 2: 'schedule.days.tue', 3: 'schedule.days.wed', 4: 'schedule.days.thu', 5: 'schedule.days.fri', 6: 'schedule.days.sat', 0: 'schedule.days.sun' };
    return t(map[d] ?? String(d));
  };
  const daysLabel = (days: number[]) => days.map(dayLabel).join(', ');

  const openEdit = () => {
    if (!data) return;
    setForm({
      name: data.name,
      courseId: data.course?.id ?? '',
      teacherId: data.teacher?.id ?? '',
      roomId: data.room?.id ?? '',
      startDate: formatDate(data.startDate).split('.').reverse().join('-'),
      days: data.days,
      startTime: data.startTime,
      endTime: data.endTime,
      maxStudents: data.maxStudents ? String(data.maxStudents) : '16',
      color: groupColorOf(data),
    });
    setEditOpen(true);
  };

  const toggleDay = (day: number) => {
    setForm((f) => ({
      ...f,
      days: f.days.includes(day) ? f.days.filter((d) => d !== day) : [...f.days, day].sort(),
    }));
  };

  const submitEdit = async () => {
    if (!data) return;
    if (!form.name.trim() || !form.courseId || !form.startDate || !form.days.length) {
      toast.error(t('common.required'), `${t('groups.form.name')}, ${t('nav.courses')}, ${t('groups.form.startDate')}, ${t('groups.form.days')}`);
      return;
    }
    if (!isValidTimeString(form.startTime) || !isValidTimeString(form.endTime) || timeToMinutes(form.endTime) <= timeToMinutes(form.startTime)) {
      toast.error(t('common.required'), t('groups.form.endTime'));
      return;
    }
    setSaving(true);
    try {
      const res = await api.patch(`/groups/${id}`, {
        name: form.name.trim(),
        courseId: form.courseId,
        teacherId: form.teacherId || null,
        roomId: form.roomId || null,
        startDate: new Date(form.startDate).toISOString(),
        days: form.days,
        startTime: form.startTime,
        endTime: form.endTime,
        maxStudents: form.maxStudents ? Number(form.maxStudents) : null,
        status: data.status,
        ...(form.color ? { color: form.color } : {}),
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
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-28" />
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const generate = async () => {
    setGenerating(true);
    try {
      const res = await api.post<{ created: number; skipped: number }>(`/groups/${id}/generate-lessons`, { weeks: 4 });
      toast.success(`${res.data.created} ${t('nav.schedule').toLowerCase()}`, `${res.data.skipped} — ${t('dash.lists.noLessonsHint')}`);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <Link href="/groups" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('groups.back')}
      </Link>

      <PageHeader
        title={data.name}
        description={[data.course?.name, data.teacher?.fullName, data.room?.name].filter(Boolean).join(' · ')}
        actions={
          <div className="flex items-center gap-2">
            <span className="inline-flex h-9 items-center gap-2 rounded-lg border border-gray-100 bg-card px-3 text-xs font-medium text-gray-600" title={t('groups.form.color')}>
              <GroupDot group={data} className="h-3.5 w-3.5" /> {t('groups.form.color')}
            </span>
            <Badge color={STATUS_BADGE_COLORS[data.status]}>{tEnum('groupStatus', data.status)}</Badge>
            {canEdit ? (
              <Button variant="outline" onClick={openEdit}>
                <Pencil className="h-4 w-4" /> {t('common.edit')}
              </Button>
            ) : null}
            {can('schedule.write') ? (
              <Button variant="outline" onClick={() => void generate()} loading={generating}>
                <Zap className="h-4 w-4" /> {t('groups.detail.generate')}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('groups.col.students')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">
            {data.studentsCount}{data.maxStudents ? <span className="text-sm text-gray-400">/{data.maxStudents}</span> : null}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('groups.detail.attendance')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{data.stats.attendancePercentage}%</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('groups.detail.collected')}</p>
          <p className="mt-1 text-lg font-bold text-brand-600">{formatCurrency(data.stats.totalPaid)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('groups.detail.debt')}</p>
          <p className={`mt-1 text-lg font-bold ${data.stats.debt > 0 ? 'text-red-600' : 'text-gray-900'}`}>{formatCurrency(data.stats.debt)}</p>
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('groups.detail.schedule')} subtitle={`${daysLabel(data.days)} · ${data.startTime}–${data.endTime}`} />
          <div className="px-5 py-4">
            <p className="text-sm text-gray-600">
              {t('groups.detail.runsFrom')} <strong>{formatDate(data.startDate)}</strong>
              {data.endDate ? <> {t('groups.detail.to')} <strong>{formatDate(data.endDate)}</strong></> : null}
            </p>
            {data.upcomingLessons.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-400">
                {t('groups.detail.noLessons')}
              </p>
            ) : (
              <ul className="mt-3 space-y-1.5">
                {data.upcomingLessons.map((l) => (
                  <li key={l.id} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm">
                    <span className="font-medium text-gray-800">{formatDate(l.date)}</span>
                    <span className="text-gray-500">{l.startTime}–{l.endTime}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title={`${t('groups.detail.students')} (${data.enrollments.length})`} />
          {data.enrollments.length === 0 ? (
            <EmptyState title={t('groups.detail.noStudents')} description={t('groups.detail.noStudentsHint')} />
          ) : (
            <ul className="divide-y divide-gray-100">
              {data.enrollments.map((e) => (
                <li key={e.id} className="flex items-center gap-1 pr-3 hover:bg-gray-50">
                  <Link href={`/students/${e.student.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-5 pr-2">
                    <Avatar name={e.student.fullName} className="h-8 w-8 text-xs" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900">{e.student.fullName}</p>
                      <p className="truncate text-xs text-gray-500">{e.student.phone}</p>
                    </div>
                    {e.trial ? (
                      <Badge color="amber">{t('trial.badge')} {Math.min(data.trialHeld ?? 0, 3)}/3</Badge>
                    ) : (
                      <Badge color={STATUS_BADGE_COLORS[e.student.status]}>{tEnum('studentStatus', e.student.status)}</Badge>
                    )}
                  </Link>
                  {can('students.write') ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      title={t('move.title')}
                      aria-label={`${t('move.title')}: ${e.student.fullName}`}
                      onClick={() => setMove({ studentId: e.student.id, studentName: e.student.fullName, enrollmentId: e.id, groupId: data.id })}
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <p className="mt-4 text-xs text-gray-400">
        {t('groups.detail.totalPrice')}: {formatCurrency(data.stats.totalPrice)} · {t('groups.detail.revenue')}: {formatCurrency(data.stats.revenue)}
      </p>

      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('groups.form.edit')}
        width="max-w-2xl"
        footer={
          <>
            <button onClick={() => setEditOpen(false)} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{t('common.cancel')}</button>
            <button onClick={submitEdit} disabled={saving} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60">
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
          <GroupColorField value={form.color} onChange={(color) => setForm({ ...form, color })} allowAuto={false} />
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
      <TransferDialog
        move={move}
        onClose={() => setMove(null)}
        onDone={() => {
          setMove(null);
          void refetch();
        }}
      />
    </div>
  );
}
