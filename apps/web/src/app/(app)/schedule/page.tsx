'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { BookOpen, CalendarDays, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { formatDate, groupColorOf, toDateInput } from '@edu-crm/shared';
import { GroupDot, groupTint } from '@/components/group-color';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageTitle } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { STATUS_BADGE_COLORS } from '@/lib/constants';

interface Lesson {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  topic?: string | null;
  status: string;
  attendedCount: number;
  group: { id: string; name: string; color?: string | null; course?: { name: string } | null };
  room?: { name: string } | null;
}

const HOURS = Array.from({ length: 14 }, (_, i) => 8 + i); // 08:00 - 21:00

function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
}

export default function SchedulePage() {
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [groupIdFilter, setGroupIdFilter] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ groupId: '', date: toDateInput(new Date()), startTime: '18:00', endTime: '19:20', roomId: '', topic: '' });

  const groups = useApiQuery<{ id: string; name: string }[]>('/groups?limit=100');
  const rooms = useApiQuery<{ id: string; name: string }[]>('/rooms');

  const from = toDateInput(weekStart);
  const to = toDateInput(new Date(weekStart.getTime() + 6 * 864e5));
  const { data, loading, error, refetch } = useApiQuery<Lesson[]>(
    `/schedule?from=${from}&to=${to}` + (groupIdFilter ? `&groupId=${groupIdFilter}` : ''),
    [from, to, groupIdFilter]
  );

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => new Date(weekStart.getTime() + i * 864e5)),
    [weekStart]
  );

  const byDay = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    for (const lesson of data ?? []) {
      const key = toDateInput(lesson.date);
      const list = map.get(key) ?? [];
      list.push(lesson);
      map.set(key, list);
    }
    return map;
  }, [data]);

  const dayKey = (d: number) => {
    const map: Record<number, string> = { 1: 'schedule.days.mon', 2: 'schedule.days.tue', 3: 'schedule.days.wed', 4: 'schedule.days.thu', 5: 'schedule.days.fri', 6: 'schedule.days.sat', 0: 'schedule.days.sun' };
    return t(map[d] ?? String(d));
  };

  const openCreate = (date?: string) => {
    setForm({ groupId: '', date: date ?? toDateInput(new Date()), startTime: '18:00', endTime: '19:20', roomId: '', topic: '' });
    setDialogOpen(true);
  };

  const submit = async () => {
    if (!form.groupId || !form.date) {
      toast.error(t('common.required'), `${t('nav.groups')} & ${t('schedule.dialog.date')}`);
      return;
    }
    setSaving(true);
    try {
      const res = await api.post('/schedule/lessons', {
        groupId: form.groupId,
        date: new Date(form.date).toISOString(),
        startTime: form.startTime,
        endTime: form.endTime,
        roomId: form.roomId || undefined,
        topic: form.topic || undefined,
      });
      toast.success(tMsg(res.message));
      setDialogOpen(false);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  // ── Drag & drop: move a planned lesson to another day / hour (keeps minutes and length) ──
  const canWrite = can('schedule.write');
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const draggingLesson = (data ?? []).find((x) => x.id === dragging) ?? null;

  const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const toHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const shiftTime = (lesson: Lesson, hour: number) => {
    const start = hour * 60 + (toMin(lesson.startTime) % 60);
    const length = toMin(lesson.endTime) - toMin(lesson.startTime);
    return { startTime: toHm(start), endTime: toHm(start + length), fits: start + length < 24 * 60 };
  };

  const moveLesson = async (lesson: Lesson, day: string, hour: number) => {
    const next = shiftTime(lesson, hour);
    if (day === toDateInput(lesson.date) && next.startTime === lesson.startTime) return;
    if (!next.fits) {
      toast.error(t('schedule.moveFailed'), t('schedule.moveTooLate'));
      return;
    }
    setMovingId(lesson.id);
    try {
      await api.patch(`/schedule/lessons/${lesson.id}`, { date: `${day}T00:00:00.000Z`, startTime: next.startTime, endTime: next.endTime });
      toast.success(t('schedule.moved', { group: lesson.group.name, date: formatDate(`${day}T00:00:00`), time: next.startTime }));
      await refetch();
    } catch (err) {
      // e.g. 409: the teacher, room or group is busy at the new time
      toast.error(t('schedule.moveFailed'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setMovingId(null);
    }
  };

  const removeLesson = async (lesson: Lesson) => {
    if (!confirm(t('schedule.confirmDelete', { date: formatDate(lesson.date), time: lesson.startTime, group: lesson.group.name }))) return;
    try {
      const res = await api.delete(`/schedule/lessons/${lesson.id}`);
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div>
      <PageTitle title={t('schedule.title')} description={t('schedule.subtitle')} />

      <div className="mb-3 mt-3 flex flex-wrap items-center gap-2 md:mt-0 lg:flex-nowrap">
        <button
          onClick={() => setWeekStart(startOfWeek(new Date(weekStart.getTime() - 7 * 864e5)))}
          className="h-10 whitespace-nowrap rounded-xl border border-gray-300/80 bg-card/50 px-3 text-sm text-gray-700 hover:bg-card"
        >
          {t('schedule.prev')}
        </button>
        <button
          onClick={() => setWeekStart(startOfWeek(new Date()))}
          className="h-10 whitespace-nowrap rounded-xl border border-gray-300/80 bg-card/50 px-3 text-sm font-semibold text-gray-700 hover:bg-card"
        >
          {t('schedule.today')}
        </button>
        <button
          onClick={() => setWeekStart(startOfWeek(new Date(weekStart.getTime() + 7 * 864e5)))}
          className="h-10 whitespace-nowrap rounded-xl border border-gray-300/80 bg-card/50 px-3 text-sm text-gray-700 hover:bg-card"
        >
          {t('schedule.next')}
        </button>
        <span className="ml-2 whitespace-nowrap text-sm font-semibold text-gray-700">
          {formatDate(weekStart)} — {formatDate(new Date(weekStart.getTime() + 6 * 864e5))}
        </span>
        <Select value={groupIdFilter} onChange={(e) => setGroupIdFilter(e.target.value)} className="ml-auto w-52 min-w-0">
          <option value="">{t('schedule.allGroups')}</option>
          {(groups.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </Select>
        {canWrite ? (
          <Button className="whitespace-nowrap" onClick={() => openCreate()}><Plus className="h-4 w-4" /> {t('schedule.addLesson')}</Button>
        ) : null}
      </div>

      {loading && !data ? (
        <Card><Skeleton className="h-[480px]" /></Card>
      ) : error ? (
        <Card><ErrorState message={error} onRetry={refetch} /></Card>
      ) : (
        <Card className="flex h-[calc(100vh-9.25rem)] min-h-[30rem] flex-col overflow-x-auto">
          <div className="flex min-h-0 min-w-[860px] flex-1 flex-col">
            {/* Header row */}
            <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-gray-100">
              <div />
              {weekDays.map((d) => (
                <div key={d.toISOString()} className="flex items-baseline justify-center gap-1.5 px-2 py-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                    {dayKey(d.getDay())}
                  </p>
                  <p className={`text-sm font-bold ${toDateInput(d) === toDateInput(new Date()) ? 'text-brand-600' : 'text-gray-800'}`}>
                    {d.getDate()}
                  </p>
                </div>
              ))}
            </div>
            {/* Time grid */}
            <div className="grid min-h-0 flex-1" style={{ gridTemplateRows: `repeat(${HOURS.length}, minmax(0, 1fr))` }}>
            {HOURS.map((hour) => (
              <div key={hour} className="grid min-h-0 grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-gray-50">
                <div className="border-r border-gray-50 pr-2 pt-1 text-right text-[11px] leading-none text-gray-400">
                  {String(hour).padStart(2, '0')}:00
                </div>
                {weekDays.map((d) => {
                  const dayKeyStr = toDateInput(d);
                  const lessons = (byDay.get(dayKeyStr) ?? []).filter(
                    (l) => Number(l.startTime.slice(0, 2)) === hour
                  );
                  const cellKey = `${dayKeyStr}|${hour}`;
                  const isTarget = dropTarget === cellKey;
                  return (
                    <div
                      key={dayKeyStr + hour}
                      onDragOver={(e) => {
                        if (!dragging) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dropTarget !== cellKey) setDropTarget(cellKey);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget((v) => (v === cellKey ? null : v));
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDropTarget(null);
                        const lesson = (data ?? []).find((x) => x.id === dragging);
                        setDragging(null);
                        if (lesson) void moveLesson(lesson, dayKeyStr, hour);
                      }}
                      className={`flex min-h-0 min-w-0 gap-1 overflow-hidden border-r border-gray-50 p-0.5 transition-colors ${
                        isTarget ? 'bg-brand-50 ring-2 ring-inset ring-brand-400' : dragging ? 'hover:bg-gray-50' : ''
                      }`}
                    >
                      {isTarget && draggingLesson ? (
                        <p className="rounded-md border border-dashed border-brand-400 px-2 py-1 text-[10.5px] font-semibold text-brand-600">
                          {shiftTime(draggingLesson, hour).startTime}–{shiftTime(draggingLesson, hour).endTime}
                        </p>
                      ) : null}
                      {lessons.map((l) => {
                        const movable = canWrite && l.status === 'PLANNED' && !movingId;
                        return (
                          <div
                            key={l.id}
                            draggable={movable}
                            onDragStart={(e) => {
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', l.id);
                              setDragging(l.id);
                            }}
                            onDragEnd={() => {
                              setDragging(null);
                              setDropTarget(null);
                            }}
                            title={[`${l.startTime}–${l.endTime}`, l.group.name, l.group.course?.name, l.room?.name, movable ? t('schedule.dragHint') : null].filter(Boolean).join(' · ')}
                            style={l.status === 'CANCELLED' ? undefined : groupTint(l.group)}
                            className={`group relative flex min-w-0 flex-1 flex-col justify-center overflow-hidden rounded-lg border bg-card/80 pl-1.5 pr-5 text-[11px] leading-tight shadow-sm transition-opacity ${
                              l.status === 'CANCELLED' ? 'border-gray-200 bg-gray-50 text-gray-400 line-through' : 'text-gray-800'
                            } ${movable ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging === l.id || movingId === l.id ? 'opacity-40' : ''}`}
                          >
                            <p className="flex items-center gap-1 whitespace-nowrap font-semibold" style={l.status === 'CANCELLED' ? undefined : { color: groupColorOf(l.group) }}>
                              {l.startTime}–{l.endTime}
                              {l.status === 'COMPLETED' ? <CheckCircle2 className="h-3 w-3" aria-label={tEnum('lessonStatus', 'COMPLETED')} /> : null}
                            </p>
                            <p className="truncate font-medium">{l.group.name}{l.room ? <span className="font-normal opacity-70"> · {l.room.name}</span> : null}</p>
                            {/* side by side in one row: a low card has no height to stack them */}
                            <span className="absolute right-0.5 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-md group-hover:bg-card group-hover:p-0.5 group-hover:shadow-sm">
                              <Link
                                href={`/lessons/${l.id}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                draggable={false}
                                className="rounded p-0.5 text-gray-500 opacity-70 transition-opacity hover:bg-brand-50 hover:text-brand-600 focus:opacity-100 group-hover:opacity-100"
                                aria-label={t('lessons.open')}
                                title={t('lessons.open')}
                              >
                                <BookOpen className="h-3.5 w-3.5" />
                              </Link>
                              {canWrite ? (
                                <button
                                  onClick={() => void removeLesson(l)}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  draggable={false}
                                  className="hidden rounded p-0.5 text-gray-400 hover:bg-red-50 hover:text-red-500 focus:block group-focus-within:block group-hover:block"
                                  aria-label={t('common.delete')}
                                  title={t('common.delete')}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
            </div>
          </div>
        </Card>
      )}

      {/* Week summary */}
      <Card className="mt-4">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <p className="text-sm font-semibold text-gray-900">{t('schedule.weekLessons', { n: (data ?? []).length })}</p>
          <CalendarDays className="h-4 w-4 text-gray-400" />
        </div>
        <div className="grid grid-cols-1 gap-2 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
          {(data ?? []).slice(0, 9).map((l) => (
            <div key={l.id} className="flex items-center gap-3 rounded-lg border border-gray-100 px-3 py-2">
              <div className="text-xs">
                <p className="font-semibold text-gray-800">{formatDate(l.date)}</p>
                <p className="text-gray-400">{l.startTime}–{l.endTime}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate text-sm font-medium text-gray-800">
                  <GroupDot group={l.group} /> {l.group.name}
                </p>
              </div>
              <Badge color={STATUS_BADGE_COLORS[l.status]}>{tEnum('lessonStatus', l.status)}</Badge>
            </div>
          ))}
        </div>
      </Card>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={t('schedule.dialog.title')}
        description={t('schedule.dialog.desc')}
        footer={
          <>
            <button onClick={() => setDialogOpen(false)} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{t('common.cancel')}</button>
            <button onClick={submit} disabled={saving} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60">
              {saving ? t('common.saving') : t('schedule.dialog.schedule')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('nav.groups')} required>
            <Select value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}>
              <option value="">{t('schedule.dialog.selectGroup')}</option>
              {(groups.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label={t('schedule.dialog.date')} required>
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label={t('schedule.dialog.start')} required>
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            </Field>
            <Field label={t('schedule.dialog.end')} required>
              <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
            </Field>
          </div>
          <Field label={t('schedule.dialog.room')}>
            <Select value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
              <option value="">{t('schedule.dialog.groupDefault')}</option>
              {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
          <Field label={t('schedule.dialog.topic')}>
            <Input value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} placeholder={t('schedule.dialog.topicPh')} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
