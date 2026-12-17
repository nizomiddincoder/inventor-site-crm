'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import clsx from 'clsx';
import { BellRing, BookOpen, CalendarClock, CalendarDays, Check, ChevronDown, ClipboardList, Clock, FolderPlus, GraduationCap, Hourglass, ListTodo, Megaphone, PhoneCall, Plus, UserX, Users, Wallet } from 'lucide-react';
import { formatCurrency, formatDate, groupColorOf } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { Badge, Button, Field, Input, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { FINANCE_CHANGED_EVENT, QuickMoneyButtons } from '@/components/finance/quick-money';
import { LeadFormDialog, type CourseOption, type ManagerOption } from '@/components/leads/lead-form-dialog';
import { ActionButton } from '@/components/dashboard/action-tile';
import { PAGE_TITLE_SLOT } from '@/components/layout/page-header';
import { useToast } from '@/components/toast';
import { RoomsBoard, type DashboardRoom } from '@/components/dashboard/center-stats';
import { PanelHead } from '@/components/dashboard/panel-head';
import { StageChip, stageSurface } from '@/components/dashboard/lead-overview';
import { L, MiniCalendar, dayKey } from '@/components/dashboard/mini-calendar';
import { FitText } from '@/components/fit-text';

interface Lesson {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  group: { id: string; name: string; color?: string | null; course: { name: string } | null; teacher: { fullName: string } | null };
  room: { name: string } | null;
}

interface GroupRow {
  id: string;
  name: string;
  color: string | null;
  course: string;
  teacher: string | null;
  students: number;
  max: number | null;
}

interface LeadTodo {
  id: string;
  fullName: string;
  phone: string;
  createdAt: string;
  nextContactAt: string | null;
  course: { name: string } | null;
}

interface AdminData {
  todo: {
    calls: { total: number; items: (LeadTodo & { late: boolean })[] };
    fresh: { total: number; items: LeadTodo[] };
    trials: { total: number; items: (LeadTodo & { today: boolean })[] };
    debtors: { total: number; sum: number; items: { id: string; fullName: string; phone: string; course: string; groups: string[]; debt: number; overdue: boolean }[] };
    absent: { total: number; items: { id: string; student: { id: string; fullName: string; phone: string; parentPhone: string | null }; group: string; date: string }[] };
    unmarked: { total: number; items: { id: string; date: string; startTime: string; endTime: string; group: { id: string; name: string; teacher: { fullName: string } | null } }[] };
  };
  seats: (GroupRow & { free: number })[];
  money: { income: number; expense: number };
  ending: (GroupRow & { endDate: string; daysLeft: number })[];
  recruiting: (GroupRow & { startDate: string })[];
  needed: { id: string; name: string; leads: number }[];
  messages: { today: number; month: number; waiting: number; clientToday: number; channels: { source: string; month: number; today: number; waiting: number }[] };
}

interface Overview {
  kpis: { activeStudents: number; activeGroups: number };
  charts: { leadFunnel: Record<string, number> };
  lists: { rooms?: DashboardRoom[] };
}

const two = (n: number) => String(n).padStart(2, '0');

/** Lines of one group together, groups by name; the order inside a group is kept. */
function byGroup<T extends { group: string }>(items: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** The branch Admin's page: the daily actions, then today's lessons and what needs attention. */
export function AdminDashboard() {
  const { can } = useAuth();
  const { t, tEnum, tMsg, lang } = useI18n();
  const overview = useApiQuery<Overview>('/dashboard?range=month');
  const admin = useApiQuery<AdminData>('/dashboard/admin');

  // the clock behind the "going on now" mark
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // lessons start and end while the page is open
  const refetchToday = admin.refetch;
  useEffect(() => {
    const timer = setInterval(() => void refetchToday(), 60_000);
    return () => clearInterval(timer);
  }, [refetchToday]);
  const refetch = overview.refetch;
  useEffect(() => {
    const onChange = () => void refetch();
    window.addEventListener(FINANCE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(FINANCE_CHANGED_EVENT, onChange);
  }, [refetch]);

  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  const from = dayKey(cursor);
  const to = dayKey(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
  const month = useApiQuery<Lesson[]>(can('schedule.read') ? `/schedule?from=${from}&to=${to}` : null);

  const marked = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of month.data ?? []) map.set(String(l.date).slice(0, 10), (map.get(String(l.date).slice(0, 10)) ?? 0) + 1);
    return map;
  }, [month.data]);
  const clock = `${two(now.getHours())}:${two(now.getMinutes())}`;
  const dayLessons = (month.data ?? []).filter((l) => String(l.date).slice(0, 10) === selected).sort((a, b) => a.startTime.localeCompare(b.startTime));
  // today only what is still ahead or going on; a day picked in the calendar shows all of it
  const lessons = selected === dayKey(now) ? dayLessons.filter((l) => l.endTime > clock && l.status !== 'CANCELLED') : dayLessons;
  const isLive = (l: Lesson) => selected === dayKey(now) && l.status !== 'CANCELLED' && l.startTime <= clock && clock < l.endTime;
  const live = lessons.filter(isLive).length;
  const [, sm, sd] = selected.split('-').map(Number);

  const [adding, setAdding] = useState(false);
  const courses = useApiQuery<CourseOption[]>(adding ? '/courses?limit=100' : null);
  const managers = useApiQuery<ManagerOption[]>(adding && can('users.manage') ? '/users?limit=100' : null);
  const changed = () => {
    void overview.refetch();
    void admin.refetch();
  };

  const data = overview.data;

  // the top bar has room for the action row only from tablet width up
  const [wide, setWide] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.getElementById(PAGE_TITLE_SLOT));
    const media = window.matchMedia('(min-width: 768px)');
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const toast = useToast();
  const [roomOpen, setRoomOpen] = useState(false);
  // which card's list is open, and where its card stands
  const [open, setOpen] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const show = (key: string, el: HTMLElement) => {
    setAnchor(el.getBoundingClientRect());
    setOpen(key);
  };
  const [reminding, setReminding] = useState<string | null>(null);
  const [reminded, setReminded] = useState<string[]>([]);
  const remind = async (key: string, path: string, body: Record<string, unknown>) => {
    setReminding(key);
    try {
      const res = await api.post(path, body);
      toast.success(tMsg(res.message));
      setReminded((keys) => [...keys, key]);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setReminding(null);
    }
  };
  /** The whole list at once, after a yes: one message per student, or per lesson for teachers. */
  const [remindingAll, setRemindingAll] = useState<string | null>(null);
  const remindAll = async (list: 'debt' | 'absent' | 'lesson', count: number, run: () => Promise<{ sent: number; noBot: number; skipped: number }>) => {
    if (!window.confirm(t(list === 'lesson' ? 'ad.confirmTeachers' : 'ad.confirmStudents', { n: count }))) return;
    setRemindingAll(list);
    try {
      const r = await run();
      const text = t('ad.allResult', { sent: r.sent, noBot: r.noBot, skipped: r.skipped });
      if (r.sent) toast.success(text);
      else toast.error(t('common.tryAgain'), text);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setRemindingAll(null);
    }
  };
  const remindAllStudents = (kind: 'debt' | 'absent', items: { studentId: string; attendanceId?: string }[]) =>
    remindAll(kind, items.length, async () => (await api.post<{ sent: number; noBot: number; skipped: number }>('/students/remind-all', { kind, items })).data);
  const remindAllTeachers = (lessonIds: string[]) =>
    remindAll('lesson', lessonIds.length, async () => {
      const done = await Promise.allSettled(lessonIds.map((id) => api.post(`/attendance/lesson/${id}/remind`, {})));
      const sent = done.filter((d) => d.status === 'fulfilled').length;
      return { sent, noBot: 0, skipped: lessonIds.length - sent };
    });
  const allButton = (list: string, count: number | undefined, onClick: () => void) =>
    count ? (
      <button
        type="button"
        onClick={onClick}
        disabled={remindingAll === list}
        title={t('ad.remindAll')}
        aria-label={t('ad.remindAll')}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-brand-500 bg-card text-brand-700 transition-colors hover:bg-brand-50 disabled:opacity-50"
      >
        <BellRing className="h-4 w-4" />
      </button>
    ) : null;
  /** The button that makes the bot remind somebody; it stays "sent" once it has worked. */
  const remindButton = (key: string, path: string, body: Record<string, unknown> = {}) => {
    const done = reminded.includes(key);
    return (
      <button
        type="button"
        onClick={() => void remind(key, path, body)}
        disabled={done || reminding === key}
        title={done ? t('ad.sent') : t('ad.remindHint')}
        aria-label={done ? t('ad.sent') : t('ad.remind')}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-300 bg-card/70 text-gray-900 transition hover:border-primary hover:bg-primary hover:text-primary-fg disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-400"
      >
        {done ? <Check className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
      </button>
    );
  };
  const a = admin.data;

  const actionRow = (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 md:flex-nowrap">
      <div className="flex gap-2 md:hidden xl:flex">
        {(
          [
            ['/students', t('nav.students'), data?.kpis.activeStudents, GraduationCap],
            ['/leads', t('nav.leads'), data ? Object.values(data.charts.leadFunnel).reduce((n, v) => n + v, 0) : undefined, Megaphone],
            ['/groups', t('nav.groups'), data?.kpis.activeGroups, Users],
          ] as const
        ).map(([href, label, value, Icon]) => (
          <Link key={href} href={href} title={label} className="flex h-12 items-center gap-2 rounded-xl border border-gray-100 bg-card px-3 shadow-card transition-colors hover:bg-gray-50">
            <Icon className="h-5 w-5 shrink-0 text-brand-600" />
            <span className="text-2xl font-extrabold leading-none tabular-nums text-gray-900">{value ?? '…'}</span>
            <span className="hidden truncate text-sm font-semibold text-gray-600 2xl:inline">{label}</span>
          </Link>
        ))}
      </div>
      <div className="ml-auto flex min-w-0 flex-wrap justify-end gap-2 md:flex-nowrap">
        <QuickMoneyButtons large />
        {can('leads.write') ? (
          <ActionButton icon={<Plus />} label={t('lb.addCard')} count={a?.messages.today ?? 0} countTitle={t('ad.addedToday')} onClick={() => setAdding(true)} />
        ) : null}
      </div>
    </div>
  );

  const rooms = data?.lists.rooms;
  // a new lead that is also due for a call is listed once, among the calls
  const due = new Set(a?.todo.calls.items.map((l) => l.id));
  const freshOnly = a?.todo.fresh.items.filter((l) => !due.has(l.id)) ?? [];
  const freshCount = a ? a.todo.fresh.total - (a.todo.fresh.items.length - freshOnly.length) : 0;
  const blocks: Block[] = [
    {
      key: 'debtors',
      group: 1,
      icon: <Wallet className="h-4 w-4" />,
      color: '#d4686a',
      title: t('ad.debtors'),
      value: a?.todo.debtors.total,
      note: a?.todo.debtors.sum ? formatCurrency(a.todo.debtors.sum) : t('ad.noDebtors'),
      action: can('students.write') ? allButton('debt', a?.todo.debtors.items.length, () => void remindAllStudents('debt', a!.todo.debtors.items.map((d) => ({ studentId: d.id })))) : null,
      width: 420,
      content: (
        <>
            {!a ? <Skeleton className="h-24" /> : a.todo.debtors.items.length === 0 ? <Empty text={t('ad.noDebtors')} /> : a.todo.debtors.items.map((d) => (
              <Row key={d.id} action={can('students.write') ? remindButton(`debt-${d.id}`, `/students/${d.id}/remind`, { kind: 'debt' }) : null} color={d.overdue ? '#d4686a' : '#cf9a45'} title={d.fullName} tag={d.groups.join(', ') || t('ad.noGroup')}>
                <span className="shrink-0 text-sm font-bold tabular-nums text-red-600">{formatCurrency(d.debt)}</span>
              </Row>
            ))}
        </>
      ),
    },
    {
      key: 'absent',
      group: 1,
      icon: <UserX className="h-4 w-4" />,
      color: 'rgb(var(--c-brand-500))',
      title: t('ad.absent'),
      value: a?.todo.absent.total,
      note: a?.todo.absent.total ? `${byGroup(a.todo.absent.items).length} ${t('ad.u.groups')}` : t('ad.noAbsent'),
      action: can('students.write') ? allButton('absent', a?.todo.absent.items.length, () => void remindAllStudents('absent', a!.todo.absent.items.map((x) => ({ studentId: x.student.id, attendanceId: x.id })))) : null,
      width: 420,
      content: (
        <>
            {!a ? <Skeleton className="h-24" /> : a.todo.absent.items.length === 0 ? <Empty text={t('ad.noAbsent')} /> : byGroup(a.todo.absent.items).map(([group, rows]) => (
              // one framed block per group, its name between two lines like a sidebar section
              <div key={group} className="shrink-0 space-y-2 rounded-2xl border border-brand-200 bg-brand-50/70 p-2 dark:border-brand-100">
                <div className="sticky top-0 z-10 -mx-1 flex items-center gap-2.5 rounded-xl bg-brand-50 px-2 py-1">
                  <span aria-hidden className="h-px flex-1 bg-brand-300" />
                  <span title={group} className="min-w-0 truncate text-center text-xs font-bold uppercase tracking-[0.1em] text-brand-700">{group}</span>
                  <span className="shrink-0 rounded-full bg-brand-600 px-1.5 text-[11px] font-bold tabular-nums leading-5 text-white">{rows.length}</span>
                  <span aria-hidden className="h-px flex-1 bg-brand-300" />
                </div>
                {rows.map((x) => (
                  <Row key={x.id} action={can('students.write') ? remindButton(`abs-${x.id}`, `/students/${x.student.id}/remind`, { kind: 'absent', attendanceId: x.id }) : null} color="rgb(var(--c-brand-500))" title={x.student.fullName} sub={formatDate(x.date)} />
                ))}
              </div>
            ))}
        </>
      ),
    },
    {
      key: 'unmarked',
      group: 1,
      icon: <ClipboardList className="h-4 w-4" />,
      color: 'rgb(var(--c-brand-500))',
      title: t('ad.unmarked'),
      value: a?.todo.unmarked.total,
      note: a?.todo.unmarked.total ? `${a.todo.unmarked.total} ${t('ad.u.lessons')}` : t('ad.noUnmarked'),
      action: can('schedule.write') ? allButton('lesson', a?.todo.unmarked.items.length, () => void remindAllTeachers(a!.todo.unmarked.items.map((l) => l.id))) : null,
      width: 420,
      content: (
        <>
            {!a ? <Skeleton className="h-24" /> : a.todo.unmarked.items.length === 0 ? <Empty text={t('ad.noUnmarked')} /> : a.todo.unmarked.items.map((l) => (
              <Row
                key={l.id}
                href="/attendance"
                action={can('schedule.write') ? remindButton(`lesson-${l.id}`, `/attendance/lesson/${l.id}/remind`) : null}
                color="rgb(var(--c-brand-500))" title={l.group.name} sub={[`${formatDate(l.date)} ${l.startTime}–${l.endTime}`, l.group.teacher?.fullName].filter(Boolean).join(' · ')}
              />
            ))}
        </>
      ),
    },
    {
      key: 'leads',
      group: 1,
      icon: <PhoneCall className="h-4 w-4" />,
      color: 'rgb(var(--c-brand-500))',
      title: t('ad.leadsCard'),
      value: a ? a.todo.calls.total + freshCount : undefined,
      note: a ? `${t('ad.callsShort')}: ${a.todo.calls.total} · ${t('ad.freshShort')}: ${freshCount}` : '',
      action: null,
      width: 420,
      content: (
        <>
          {!a ? (
            <Skeleton className="h-24" />
          ) : a.todo.calls.total + freshCount === 0 ? (
            <Empty text={t('ad.noCalls')} />
          ) : (
            <>
              {a.todo.calls.items.length ? <ListLabel text={t('ad.calls')} /> : null}
              {a.todo.calls.items.map((l) => (
                <Row key={l.id} href={`/leads/${l.id}`} color="rgb(var(--c-brand-500))" title={l.fullName} sub={[l.phone, l.course?.name, formatDate(l.nextContactAt!)].filter(Boolean).join(' · ')}>
                  <Badge color={l.late ? 'red' : 'blue'}>{l.late ? t('ad.late') : t('ad.todayShort')}</Badge>
                </Row>
              ))}
              {freshOnly.length ? <ListLabel text={t('ad.fresh')} /> : null}
              {freshOnly.map((l) => {
                const days = Math.floor((now.getTime() - Date.parse(l.createdAt)) / 86_400_000);
                return (
                  <Row key={l.id} href={`/leads/${l.id}`} color="rgb(var(--c-brand-500))" title={l.fullName} sub={[l.phone, l.course?.name].filter(Boolean).join(' · ')}>
                    <Badge color={days >= 2 ? 'red' : 'violet'}>{days ? t('ad.daysAgo', { n: days }) : t('ad.todayShort')}</Badge>
                  </Row>
                );
              })}
            </>
          )}
        </>
      ),
    },
    {
      key: 'trials',
      group: 1,
      icon: <GraduationCap className="h-4 w-4" />,
      color: '#cf9a45',
      title: t('ad.trials'),
      value: a?.todo.trials.total,
      note: a?.todo.trials.total ? `${a.todo.trials.total} ${t('ad.u.leads')}` : t('ad.noTrials'),
      action: null,
      width: 420,
      content: (
        <>
            {!a ? <Skeleton className="h-24" /> : a.todo.trials.items.length === 0 ? <Empty text={t('ad.noTrials')} /> : a.todo.trials.items.map((l) => (
              <Row key={l.id} href={`/leads/${l.id}`} color="#cf9a45" title={l.fullName} sub={[l.phone, l.course?.name, l.nextContactAt ? formatDate(l.nextContactAt) : null].filter(Boolean).join(' · ')}>
                {l.today ? <Badge color="amber">{t('ad.todayShort')}</Badge> : null}
              </Row>
            ))}
        </>
      ),
    },
    {
      key: 'ending',
      group: 2,
      icon: <Hourglass className="h-4 w-4" />,
      color: '#cf9a45',
      title: t('ad.ending'),
      value: a?.ending.length,
      note: a?.ending.length ? `${a.ending.length} ${t('ad.u.groups')}` : t('ad.noEnding'),
      action: null,
      width: 420,
      content: (
        <>
          {!a ? (
            <Skeleton className="h-24" />
          ) : a.ending.length === 0 ? (
            <Empty text={t('ad.noEnding')} />
          ) : (
            a.ending.map((g) => (
              <Row key={g.id} href={`/groups/${g.id}`} color={groupColorOf(g)} title={g.name} sub={`${g.course} · ${g.students} ${t('ad.students')} · ${formatDate(g.endDate)}`}>
                <Badge color={g.daysLeft <= 14 ? 'red' : 'amber'}>{g.daysLeft < 0 ? t('ad.over') : t('ad.left', { n: g.daysLeft })}</Badge>
              </Row>
            ))
          )}
        </>
      ),
    },
    {
      key: 'open',
      group: 2,
      icon: <FolderPlus className="h-4 w-4" />,
      color: '#4a9d7f',
      title: t('ad.open'),
      value: a ? a.needed.length + a.recruiting.length : undefined,
      note: a && a.needed.length + a.recruiting.length ? `${a.needed.length + a.recruiting.length} ${t('ad.u.courses')}` : t('ad.noOpen'),
      action: null,
      width: 420,
      content: (
        <>
          {!a ? (
            <Skeleton className="h-24" />
          ) : a.needed.length === 0 && a.recruiting.length === 0 ? (
            <Empty text={t('ad.noOpen')} />
          ) : (
            <>
              {a.needed.map((c) => (
                <Row key={c.id} href="/groups" color="#cf9a45" title={c.name} sub={t('ad.waiting', { n: c.leads })}>
                  <Badge color="amber">{t('ad.needed')}</Badge>
                </Row>
              ))}
              {a.recruiting.map((g) => (
                <Row key={g.id} href={`/groups/${g.id}`} color={groupColorOf(g)} title={g.name} sub={`${g.course} · ${t('ad.start')}: ${formatDate(g.startDate)} · ${g.students}${g.max ? ` / ${g.max}` : ''} ${t('ad.students')}`}>
                  <Badge color="green">{t('ad.recruiting')}</Badge>
                </Row>
              ))}
            </>
          )}
        </>
      ),
    },
  ];
  const shown = blocks.find((b) => b.key === open);
  const tiles = () =>
    blocks.map((b) => <Tile key={b.key} block={b} open={open === b.key} onToggle={(el) => (open === b.key ? close() : show(b.key, el))} />);

  return (
    <div className="space-y-4">
      {/* ── 1. Three numbers, then the daily actions at the end: in the top bar on wide screens ── */}
      {wide && slot ? createPortal(actionRow, slot) : <div>{actionRow}</div>}

      {/* ── 2. The first screen: what has to be done, one card each (its list drops down under it), and the rooms ── */}
      <section className="flex flex-col gap-3 md:h-[calc(100vh-5.5rem)] md:min-h-[34rem]">
        <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900">
          <ListTodo className="h-5 w-5 text-brand-600" /> {t('ad.todo')}
        </h2>
        {/* seven cards: four, then three a little wider */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-12 lg:[&>*]:col-span-3 lg:[&>*:nth-child(n+5)]:col-span-4">{tiles()}</div>
        {/* the rooms take whatever height is left, so the screen is full and nothing of it is cut off */}
        {rooms ? (
          <div className="flex min-h-[11rem] flex-1 flex-col">
            <RoomsBoard
              fill
              accent="rgb(var(--c-brand-500))"
              rooms={rooms}
              canEdit={can('rooms.write')}
              onChanged={() => void overview.refetch()}
              action={
                can('rooms.write') ? (
                  <Button size="sm" onClick={() => setRoomOpen(true)}>
                    <Plus className="h-3.5 w-3.5" /> {t('ad.room.add')}
                  </Button>
                ) : null
              }
            />
          </div>
        ) : null}
      </section>

      {/* ── 4. Today's lessons and the calendar ── */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Section
          className="xl:col-span-2"
          color="rgb(var(--c-brand-500))"
          icon={<CalendarClock className="h-4 w-4" />}
          title={`${t('ad.today')} · ${sd} ${L[lang].months[sm! - 1]}`}
          info={<span className="font-bold text-gray-900">{lessons.length} {t('ad.u.lessons')}</span>}
          aside={
            <>
              {live ? <LiveBadge label={`${t('ad.now')}: ${live}`} /> : null}
              <Link href="/schedule" className="whitespace-nowrap text-xs font-bold text-brand-600 hover:text-brand-700">{t('dash.lists.viewSchedule')}</Link>
            </>
          }
        >
          <div className="max-h-[17rem] flex-1 overflow-y-auto p-3">
            {month.loading && !month.data ? (
              <Skeleton className="h-40" />
            ) : lessons.length === 0 ? (
              <p className="py-12 text-center text-sm text-gray-400">{t(dayLessons.length ? 'ad.lessonsDone' : 'ad.noLessons')}</p>
            ) : (
              <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {lessons.map((l) => {
                  const on = isLive(l);
                  return (
                    <li key={l.id}>
                      <Link
                        href={`/groups/${l.group.id}`}
                        className={clsx('flex items-center gap-3 rounded-2xl border p-2.5 transition-colors', on ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/30' : 'border-gray-100 bg-card hover:bg-gray-50')}
                      >
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: groupColorOf(l.group) }}>
                          <BookOpen className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-gray-900">{l.group.name}</span>
                          <span className="flex items-center gap-1 truncate text-xs text-gray-600">
                            <Clock className="h-3 w-3 shrink-0" /> <span className="font-semibold tabular-nums">{l.startTime}–{l.endTime}</span>
                            {l.room ? <span className="truncate">· {l.room.name}</span> : null}
                          </span>
                          {l.group.teacher ? <span className="block truncate text-xs text-gray-500">{l.group.teacher.fullName}</span> : null}
                        </span>
                        {on ? <LiveBadge label={t('ad.now')} /> : l.status === 'CANCELLED' ? <Badge color="red">{tEnum('lessonStatus', l.status)}</Badge> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Section>

        <Section color="rgb(var(--c-brand-500))" icon={<CalendarDays className="h-4 w-4" />} title={t('dash.calendar.title')} info={`${L[lang].months[cursor.getMonth()]} ${cursor.getFullYear()}`}>
          <div className="px-4 pb-3 pt-2">
          <MiniCalendar
            marked={marked}
            lang={lang}
            cursor={cursor}
            onCursor={setCursor}
            selected={selected}
            onSelect={(key, d) => {
              setSelected(key);
              if (d.getMonth() !== cursor.getMonth()) setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
            }}
          />
          </div>
        </Section>
      </div>

      {shown && anchor ? (
        <Drop anchor={anchor} width={shown.width} onClose={close}>
          <PanelHead color={shown.color} icon={shown.icon} title={shown.title} info={shown.note} aside={shown.action} />
          <div className="max-h-[23.75rem] space-y-2 overflow-y-auto overflow-x-hidden px-3 py-2.5 [scrollbar-color:auto] [scrollbar-width:auto]">{shown.content}</div>
        </Drop>
      ) : null}

      {/* room for the open list, so the page (and the side and top bars with it) reaches under it */}
      {shown ? <div aria-hidden className="h-24" /> : null}

      {roomOpen ? <RoomDialog onClose={() => setRoomOpen(false)} onSaved={() => void overview.refetch()} /> : null}

      {adding ? (
        <LeadFormDialog open onClose={() => setAdding(false)} onSaved={changed} lead={null} courses={courses.data ?? []} managers={managers.data ?? []} />
      ) : null}
    </div>
  );
}

function LiveBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-red-500 px-2.5 py-1 text-[11px] font-bold text-white">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
      </span>
      {label}
    </span>
  );
}

/** A block of the page in the app's style: washed in its colour, with a raised icon. */
function Section({ color, icon, title, info, aside, className, children }: { color: string; icon: ReactNode; title: string; info?: ReactNode; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={clsx('flex min-w-0 flex-col rounded-3xl border bg-card/80 shadow-card backdrop-blur-xl', className)} style={stageSurface(color)}>
      <PanelHead color={color} icon={icon} title={title} info={info} aside={aside} />
      {children}
    </div>
  );
}

interface Block {
  key: string;
  /** 1: today's work, 2: the centre. */
  group: number;
  icon: ReactNode;
  color: string;
  title: string;
  value?: number;
  note: string;
  action: ReactNode;
  width: number;
  content: ReactNode;
}

/** A compact card like the Rahbar's: the name, one big figure, a line under it. */
function Tile({ block: b, open, onToggle }: { block: Block; open: boolean; onToggle: (el: HTMLElement) => void }) {
  return (
    <button
      type="button"
      data-tile
      aria-expanded={open}
      onClick={(e) => onToggle(e.currentTarget)}
      className={clsx('row-card flex min-w-0 flex-col gap-1.5 rounded-3xl border bg-card p-3 text-left shadow-card', open && 'ring-2 ring-brand-500/50')}
      style={{ ['--stage' as string]: b.color }}
    >
      <span className="flex w-full items-center gap-2">
        <StageChip color={b.color}>{b.icon}</StageChip>
        <span className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-tight text-gray-900">{b.title}</span>
        <ChevronDown className={clsx('h-4 w-4 shrink-0 text-gray-500 transition-transform', open && 'rotate-180')} />
      </span>
      <FitText min={20} className="text-5xl font-extrabold leading-none tracking-tight tabular-nums text-gray-900">
        {b.value ?? '…'}
      </FitText>
      <span title={b.note} className="block w-fit max-w-full truncate rounded-xl bg-gray-100 px-2.5 py-1 text-[11px] font-medium leading-snug text-gray-600">
        {b.note}
      </span>
    </button>
  );
}

/** The list under an open card. It lies on the page, so a long one is reached by scrolling. */
function Drop({ anchor, width, onClose, children }: { anchor: DOMRect; width: number; onClose: () => void; children: ReactNode }) {
  // the card's place on the page, fixed at the moment it was opened
  const [place] = useState(() => ({ x: window.scrollX, y: window.scrollY }));
  // a list opened under a card near the bottom is brought into view
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 250);
    return () => clearTimeout(timer);
  }, [anchor]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      // other cards switch the list themselves; dialogs and a room's own pop-up belong to it
      if ((e.target as HTMLElement).closest?.('[data-drop], [data-tile], [role="dialog"]')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const wide = Math.min(Math.max(width, anchor.width), window.innerWidth - 16);
  const left = Math.min(Math.max(8, anchor.left), Math.max(8, window.innerWidth - wide - 24));
  return createPortal(
    <div
      ref={box}
      data-drop
      className="absolute z-40 animate-fade-in overflow-hidden rounded-3xl border bg-card shadow-popover"
      style={{ left: left + place.x, top: anchor.bottom + 8 + place.y, width: wide }}
    >
      {children}
    </div>,
    document.body
  );
}

/**
 * One line of a list: a link to a page (`href`) or a plain line. `tag` is the group a
 * student belongs to; `action` is a button of its own beside the line.
 */
function Row({
  href,
  action,
  color,
  title,
  tag,
  sub,
  children,
}: {
  href?: string;
  action?: ReactNode;
  color: string;
  title: string;
  tag?: string;
  sub?: string;
  children?: ReactNode;
}) {
  const main = 'flex h-full min-w-0 flex-1 items-center gap-3 px-3 text-left';
  const body = (
    <>
      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold leading-5 text-gray-900">{title}</span>
        {tag ? (
          <span className="mt-1 flex h-5 items-center justify-between gap-2">
            <span className="min-w-0 truncate rounded-md bg-brand-50 px-1.5 text-xs font-bold leading-5 text-brand-700">{tag}</span>
            <span className="shrink-0 whitespace-nowrap">{children}</span>
          </span>
        ) : (
          <span className="mt-1 block truncate text-xs leading-5 text-gray-500" title={sub}>{sub}</span>
        )}
      </span>
      {tag ? null : children}
    </>
  );
  return (
    <div className="row-card h-[4.25rem] shrink-0 overflow-hidden rounded-2xl border border-gray-100 bg-card" style={{ ['--stage' as string]: color }}>
      <div className="flex h-full items-center">
        {href ? (
          <Link href={href} className={clsx(main, 'hover:bg-gray-50')}>
            {body}
          </Link>
        ) : (
          <div className={main}>{body}</div>
        )}
        {action ? <span className="shrink-0 pr-3">{action}</span> : null}
      </div>
    </div>
  );
}

/** A new room of the Admin's branch: its name and how many it seats. */
function RoomDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const res = await api.post('/rooms', { name: name.trim(), capacity: capacity ? Number(capacity) : null });
      toast.success(tMsg(res.message));
      onSaved();
      onClose();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('ad.room.add')}
      width="max-w-sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!name.trim()}>
            {t('common.add')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t('ad.room.name')} required>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        <Field label={t('ad.room.capacity')}>
          <Input type="number" min={1} inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Dialog>
  );
}

/** The name of a part inside a list. */
function ListLabel({ text }: { text: string }) {
  return <p className="px-1 pt-1 text-xs font-bold uppercase tracking-wide text-gray-500">{text}</p>;
}

function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-sm text-gray-400">{text}</p>;
}
