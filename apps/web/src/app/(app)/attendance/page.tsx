'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Save, XCircle } from 'lucide-react';
import type { AttendanceStatus } from '@edu-crm/shared';
import { AttendanceStatus as AttendanceStatusEnum, formatDate, formatTime } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Select, Skeleton } from '@/components/ui';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { GroupCards } from '@/components/groups/group-cards';

interface Roster {
  lesson: {
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    status: string;
    topic?: string | null;
    group: { id: string; name: string };
  };
  roster: {
    enrollmentId: string;
    student: { id: string; fullName: string };
    status: AttendanceStatus | null;
    note?: string | null;
  }[];
  stats: { total: number; marked: number; present: number; absent: number; late: number; excused: number };
}

const STATUS_STYLES: Record<string, string> = {
  PRESENT: 'bg-emerald-600 text-white',
  LATE: 'bg-amber-500 text-white',
  ABSENT: 'bg-red-500 text-white',
  EXCUSED: 'bg-sky-500 text-white',
};

export default function AttendancePage() {
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [groupId, setGroupId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [saving, setSaving] = useState(false);

  const groups = useApiQuery<{ id: string; name: string }[]>('/groups?limit=100&status=ACTIVE,RECRUITING');
  const lessons = useApiQuery<{ id: string; date: string; startTime: string; status: string }[]>(
    groupId ? `/schedule?groupId=${groupId}` : null,
    [groupId]
  );

  useEffect(() => {
    // open the latest lesson that has taken place (today's counts); only a new group shows one still to come
    const today = new Date().toISOString().slice(0, 10);
    const sorted = [...(lessons.data ?? [])].sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
    const latest = sorted.filter((l) => l.date.slice(0, 10) <= today).pop() ?? sorted[0];
    if (latest && !lessonId) setLessonId(latest.id);
  }, [lessons.data, lessonId]);

  const roster = useApiQuery<Roster>(lessonId ? `/attendance/lesson/${lessonId}` : null, [lessonId]);

  useEffect(() => {
    if (roster.data) {
      const initial: Record<string, AttendanceStatus> = {};
      for (const r of roster.data.roster) {
        if (r.status) initial[r.enrollmentId] = r.status;
      }
      setMarks(initial);
    }
  }, [roster.data]);

  const canWrite = can('attendance.write');
  // attendance of the last month, shown on each group's card
  const stats = useApiQuery<{ byGroup: { id: string; percentage: number }[] }>(groupId ? null : '/attendance/stats');
  const rate = new Map((stats.data?.byGroup ?? []).map((g) => [g.id, g.percentage]));

  const save = async () => {
    if (!roster.data) return;
    const records = roster.data.roster
      .filter((r) => marks[r.enrollmentId])
      .map((r) => ({ enrollmentId: r.enrollmentId, status: marks[r.enrollmentId] }));
    if (records.length === 0) return;
    setSaving(true);
    try {
      const res = await api.put(`/attendance/lesson/${lessonId}`, { records });
      toast.success(tMsg(res.message), `${records.length} ${t('students.title').toLowerCase()}`);
      void roster.refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const markAllPresent = () => {
    if (!roster.data) return;
    const next: Record<string, AttendanceStatus> = {};
    for (const r of roster.data.roster) next[r.enrollmentId] = AttendanceStatusEnum.PRESENT;
    setMarks(next);
  };

  return (
    <div>
      <PageHeader
        title={t('attendance.title')}
        description={t('attendance.subtitle')}
        actions={
          canWrite && roster.data ? (
            <div className="flex gap-2">
              <Button variant="outline" onClick={markAllPresent}>{t('attendance.markAllPresent')}</Button>
              <Button onClick={() => void save()} loading={saving}>
                <Save className="h-4 w-4" /> {t('attendance.save')}
              </Button>
            </div>
          ) : undefined
        }
      >
          {groupId ? (
            <Button
              variant="outline"
              onClick={() => {
                setGroupId('');
                setLessonId('');
              }}
            >
              <ArrowLeft className="h-4 w-4" /> {t('gc.all')}
            </Button>
          ) : null}
          <Select
            value={groupId}
            onChange={(e) => {
              setGroupId(e.target.value);
              setLessonId('');
            }}
            className="w-56"
          >
            <option value="">{t('attendance.selectGroup')}</option>
            {(groups.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
          <Select value={lessonId} onChange={(e) => setLessonId(e.target.value)} className="w-72" disabled={!groupId}>
            <option value="">{groupId ? t('attendance.selectLesson') : t('attendance.pickGroupFirst')}</option>
            {(lessons.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {formatDate(l.date)} {l.startTime} {l.status === 'COMPLETED' ? '✓' : ''}
              </option>
            ))}
          </Select>
      </PageHeader>

      {!groupId ? (
        <GroupCards
          figure={(g) => ({ value: rate.has(g.id) ? `${rate.get(g.id)}%` : '—', label: t('gc.attendance') })}
          onPick={(g) => {
            setGroupId(g.id);
            setLessonId('');
          }}
        />
      ) : roster.loading && !roster.data ? (
        <Card><Skeleton className="h-96" /></Card>
      ) : roster.error ? (
        <Card><ErrorState message={roster.error} onRetry={roster.refetch} /></Card>
      ) : roster.data ? (
        <>
          <Card className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  {roster.data.lesson.group.name} — {formatDate(roster.data.lesson.date)}, {formatTime(roster.data.lesson.startTime)}–{formatTime(roster.data.lesson.endTime)}
                </p>
                <p className="text-xs text-gray-500">{roster.data.roster.length} {t('attendance.students')} · {roster.data.stats.marked} {t('attendance.alreadyMarked')}</p>
              </div>
              <Badge color={STATUS_BADGE_COLORS[roster.data.lesson.status]}>{tEnum('lessonStatus', roster.data.lesson.status)}</Badge>
            </div>
          </Card>

          <Card>
            <CardHeader title={t('attendance.roster')} />
            {roster.data.roster.length === 0 ? (
              <EmptyState title={t('attendance.noActiveStudents')} />
            ) : (
              <ul className="divide-y divide-gray-100">
                {roster.data.roster.map((r) => (
                  <li key={r.enrollmentId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <Avatar name={r.student.fullName} className="h-9 w-9 text-xs" />
                    <div className="min-w-[160px] flex-1">
                      <p className="text-sm font-medium text-gray-900">{r.student.fullName}</p>
                      {r.note ? <p className="text-xs text-gray-400">{r.note}</p> : null}
                    </div>
                    {!canWrite ? (
                      r.status ? (
                        <Badge color={STATUS_BADGE_COLORS[r.status]}>{tEnum('attendanceStatus', r.status)}</Badge>
                      ) : (
                        <Badge color="gray">{t('gc.notMarked')}</Badge>
                      )
                    ) : null}
                    <div className={canWrite ? 'flex gap-1' : 'hidden'}>
                      {Object.values(AttendanceStatusEnum).map((s) => (
                        <button
                          key={s}
                          disabled={!canWrite}
                          onClick={() => setMarks((m) => ({ ...m, [r.enrollmentId]: s }))}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                            marks[r.enrollmentId] === s ? STATUS_STYLES[s] : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                          }`}
                        >
                          {tEnum('attendanceStatus', s)}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : null}

      {canWrite && groupId ? (
      <Card className="mt-4">
        <CardHeader title={t('attendance.howTitle')} />
        <div className="flex flex-wrap gap-6 px-5 py-4 text-xs text-gray-500">
          <span className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-brand-500" /> {t('attendance.how1')}</span>
          <span className="flex items-center gap-1.5"><XCircle className="h-4 w-4 text-red-400" /> {t('attendance.how2')}</span>
        </div>
      </Card>
      ) : null}
    </div>
  );
}
