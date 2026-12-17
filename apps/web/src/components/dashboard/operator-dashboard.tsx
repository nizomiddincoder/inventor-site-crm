'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { GraduationCap, Megaphone, Phone, PhoneCall, UserX, Wallet } from 'lucide-react';
import { formatCurrency, formatDate, formatNumber, groupColorOf } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { Avatar, Badge, Card, ErrorState, Skeleton } from '@/components/ui';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { FINANCE_CHANGED_EVENT, QuickMoneyButtons } from '@/components/finance/quick-money';
import { LeadStatusBlock, type LeadStageRow } from '@/components/dashboard/lead-overview';
import { L, MiniCalendar, dayKey } from '@/components/dashboard/mini-calendar';
import { RoomsBoard, type DashboardRoom } from '@/components/dashboard/center-stats';

interface LeadRow {
  id: string;
  fullName: string;
  phone: string;
  status: string;
  createdAt?: string;
  nextContactAt?: string | null;
  course: { name: string } | null;
}

interface OperatorData {
  students: { total: number; frozen: number };
  leads: { total: number; items: LeadRow[] };
  calls: { total: number; items: LeadRow[] };
  debtors: { total: number; sum: number; items: { id: string; fullName: string; phone: string; debt: number }[] };
  absent: {
    days: number;
    total: number;
    items: { id: string; fullName: string; phone: string; parentPhone: string | null; missed: number; lastDate: string; group: string }[];
  };
}

interface Lesson {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  group: { id: string; name: string; color?: string | null; course: { name: string } | null; teacher: { fullName: string } | null };
  room: { name: string } | null;
}

const TEXT = {
  uz: {
    calls: "Qo'ng'iroq qilish kerak",
    callsSub: 'yangi va muddati kelgan',
    debtors: 'Qarzdorlar',
    absent: 'Kelmaganlar',
    absentSub: 'oxirgi {n} kunda',
    leadsSub: 'jami',
    studentsSub: 'faol',
    frozen: '{n} tasi muzlatilgan',
    recentLeads: "Oxirgi leadlar",
    all: 'Hammasini ko‘rish',
    none: "Hozircha hech kim yo'q",
    missed: '{n} ta dars qoldirgan',
    parent: 'Ota-onasi',
    shown: '{n} tasi ko‘rsatilgan, jami {total}',
    schedule: 'Dars jadvali',
    time: 'Vaqt',
    group: 'Guruh',
    teacher: "O'qituvchi",
    room: 'Xona',
    state: 'Holat',
    noLessons: "Bu kunga dars yo'q",
  },
  ru: {
    calls: 'Нужно позвонить',
    callsSub: 'новые и по сроку',
    debtors: 'Должники',
    absent: 'Пропустившие',
    absentSub: 'за последние {n} дн.',
    leadsSub: 'всего',
    studentsSub: 'активные',
    frozen: '{n} заморожено',
    recentLeads: 'Последние лиды',
    all: 'Показать всех',
    none: 'Пока никого нет',
    missed: 'пропущено уроков: {n}',
    parent: 'Родители',
    shown: 'показано {n} из {total}',
    schedule: 'Расписание уроков',
    time: 'Время',
    group: 'Группа',
    teacher: 'Преподаватель',
    room: 'Кабинет',
    state: 'Статус',
    noLessons: 'В этот день уроков нет',
  },
  en: {
    calls: 'To call',
    callsSub: 'new and due',
    debtors: 'Debtors',
    absent: 'Absent',
    absentSub: 'in the last {n} days',
    leadsSub: 'total',
    studentsSub: 'active',
    frozen: '{n} frozen',
    recentLeads: 'Latest leads',
    all: 'See all',
    none: 'Nobody here yet',
    missed: 'missed lessons: {n}',
    parent: 'Parent',
    shown: 'showing {n} of {total}',
    schedule: 'Lesson schedule',
    time: 'Time',
    group: 'Group',
    teacher: 'Teacher',
    room: 'Room',
    state: 'Status',
    noLessons: 'No lessons on this day',
  },
};

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));

type ListKey = 'calls' | 'leads' | 'debtors' | 'absent';

/** The Operator's home: who to call, the centre's numbers, the schedule and the rooms. */
export function OperatorDashboard() {
  const { can } = useAuth();
  const { t, tEnum, lang } = useI18n();
  const x = TEXT[lang];
  const router = useRouter();

  const { data, error, refetch } = useApiQuery<OperatorData>('/dashboard/operator');
  const stages = useApiQuery<{ stages: LeadStageRow[] }>('/leads/overview');
  const board = useApiQuery<{ lists: { rooms?: DashboardRoom[] } }>('/dashboard?range=month');
  const [list, setList] = useState<ListKey>('calls');

  // A payment taken from the top bar changes who still owes.
  useEffect(() => {
    const onChange = () => void refetch();
    window.addEventListener(FINANCE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(FINANCE_CHANGED_EVENT, onChange);
  }, [refetch]);

  // ── Calendar: month shown and picked day ──
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  const [sy, sm, sd] = selected.split('-').map(Number);
  const month = useApiQuery<Lesson[]>(`/schedule?from=${dayKey(cursor)}&to=${dayKey(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0))}`);
  const followUps = useApiQuery<LeadRow[]>(
    `/leads?limit=20&sortBy=createdAt&nextContactFrom=${encodeURIComponent(new Date(sy, sm - 1, sd).toISOString())}&nextContactTo=${encodeURIComponent(new Date(sy, sm - 1, sd + 1).toISOString())}`
  );

  const marked = new Map<string, number>();
  for (const l of month.data ?? []) {
    const k = String(l.date).slice(0, 10);
    marked.set(k, (marked.get(k) ?? 0) + 1);
  }
  const lessons = (month.data ?? []).filter((l) => String(l.date).slice(0, 10) === selected);
  const dayTitle = `${selected === dayKey(new Date()) ? `${t('dash.day.today')}, ` : ''}${sd} ${L[lang].months[sm - 1]}`;

  const cards: { key: ListKey | 'students'; label: string; value: number; sub: string; hue: string; icon: ReactNode }[] = data
    ? [
        { key: 'leads', label: t('nav.leads'), value: data.leads.total, sub: x.leadsSub, hue: 'sky', icon: <Megaphone className="h-5 w-5" /> },
        { key: 'students', label: t('nav.students'), value: data.students.total, sub: data.students.frozen ? fill(x.frozen, { n: data.students.frozen }) : x.studentsSub, hue: 'brand', icon: <GraduationCap className="h-5 w-5" /> },
        { key: 'calls', label: x.calls, value: data.calls.total, sub: x.callsSub, hue: 'amber', icon: <PhoneCall className="h-5 w-5" /> },
        { key: 'debtors', label: x.debtors, value: data.debtors.total, sub: formatCurrency(data.debtors.sum), hue: 'red', icon: <Wallet className="h-5 w-5" /> },
        { key: 'absent', label: x.absent, value: data.absent.total, sub: fill(x.absentSub, { n: data.absent.days }), hue: 'violet', icon: <UserX className="h-5 w-5" /> },
      ]
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2"><QuickMoneyButtons /></div>
      {error && !data ? (
        <Card>
          <ErrorState message={error} onRetry={refetch} />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {data ? cards.map(renderCard) : Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-3xl" />)}
        </div>
      )}

      {data ? renderList(data) : null}

      {stages.data ? <LeadStatusBlock className="" rows={stages.data.stages} onShowAll={(status) => router.push(`/leads?status=${status}`)} /> : null}

      {/* ── Calendar + the picked day's timetable ── */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="min-w-0 p-4">
          <h3 className="mb-2 text-[14px] font-semibold text-gray-900">{t('dash.calendar.title')}</h3>
          <MiniCalendar
            marked={marked}
            lang={lang}
            cursor={cursor}
            onCursor={setCursor}
            selected={selected}
            onSelect={(key, d) => {
              setSelected(key);
              if (d.getMonth() !== cursor.getMonth() || d.getFullYear() !== cursor.getFullYear()) {
                setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
              }
            }}
          />
        </Card>

        <Card className="min-w-0 p-4 xl:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-semibold text-gray-900">
              {x.schedule} <span className="font-normal text-gray-400">· {dayTitle}</span>
            </h3>
            <Link href="/schedule" className="whitespace-nowrap text-xs font-medium text-brand-600 hover:text-brand-700">
              {t('dash.lists.viewSchedule')}
            </Link>
          </div>
          {month.loading && !month.data ? (
            <Skeleton className="h-32 rounded-xl" />
          ) : lessons.length === 0 ? (
            <p className="rounded-xl bg-gray-50 py-8 text-center text-xs text-gray-400">{x.noLessons}</p>
          ) : (
            <div className="max-h-80 overflow-auto">
              <table className="w-full min-w-[560px] text-left text-[13px]">
                <thead>
                  <tr className="text-xs text-gray-500">
                    {[x.time, x.group, x.teacher, x.room, x.state].map((h) => (
                      <th key={h} className="sticky top-0 bg-gray-50 px-3 py-2 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lessons.map((l) => (
                    <tr key={l.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="whitespace-nowrap px-3 py-2.5 font-semibold tabular-nums text-gray-900">
                        {l.startTime}–{l.endTime}
                      </td>
                      <td className="px-3 py-2.5">
                        <Link href={`/groups/${l.group.id}`} className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: groupColorOf(l.group) }} />
                          <span>
                            <span className="block font-medium text-gray-900">{l.group.name}</span>
                            <span className="block text-[11px] text-gray-400">{l.group.course?.name}</span>
                          </span>
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-gray-600">{l.group.teacher?.fullName ?? '—'}</td>
                      <td className="px-3 py-2.5 text-gray-600">{l.room?.name ?? '—'}</td>
                      <td className="px-3 py-2.5 text-gray-600">{tEnum('lessonStatus', l.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {followUps.data?.length ? (
            <div className="mt-4 border-t border-gray-100 pt-3">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{t('dash.day.followUps')}</p>
              <ul className="max-h-56 overflow-y-auto">{followUps.data.map(leadItem)}</ul>
            </div>
          ) : null}
        </Card>
      </div>

      {board.data?.lists.rooms ? (
        <RoomsBoard rooms={board.data.lists.rooms} canEdit={can('settings.manage')} onChanged={() => void board.refetch()} />
      ) : null}
    </div>
  );

  function renderCard(c: (typeof cards)[number]) {
    const active = list === c.key;
    const tint = (step: number, alpha: number) => `rgb(var(--c-${c.hue}-${step}) / ${alpha})`;
    return (
      <button
        key={c.key}
        type="button"
        // students have their own page; the other four open their list underneath
        onClick={() => (c.key === 'students' ? router.push('/students') : setList(c.key))}
        aria-pressed={c.key === 'students' ? undefined : active}
        className={clsx('flex min-w-0 flex-col rounded-3xl border bg-card p-4 text-left shadow-card transition-all hover:-translate-y-0.5', active && 'ring-2')}
        style={{
          borderColor: tint(500, active ? 0.8 : 0.35),
          backgroundImage: `linear-gradient(135deg, ${tint(500, 0.16)}, ${tint(500, 0.02)} 60%)`,
          ['--tw-ring-color' as string]: tint(500, 0.35),
        }}
      >
        <span className="flex items-center gap-2.5">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white"
            style={{ backgroundImage: `linear-gradient(145deg, ${tint(400, 1)}, ${tint(600, 1)})` }}
          >
            {c.icon}
          </span>
          <span className="text-sm font-semibold leading-tight text-gray-900">{c.label}</span>
        </span>
        <span className="mt-3 block text-5xl font-semibold leading-none tracking-tight tabular-nums text-gray-900">{formatNumber(c.value)}</span>
        <span className="mt-2 block w-fit max-w-full truncate rounded-2xl bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-600">{c.sub}</span>
      </button>
    );
  }

  function renderList(d: OperatorData) {
    const view = {
      calls: { title: x.calls, href: '/leads', total: d.calls.total, rows: d.calls.items.map(leadItem) },
      leads: { title: x.recentLeads, href: '/leads', total: d.leads.total, rows: d.leads.items.map(leadItem) },
      debtors: {
        title: x.debtors,
        href: '/debts',
        total: d.debtors.total,
        rows: d.debtors.items.map((s) =>
          personItem(s.id, `/students/${s.id}`, s.fullName, s.phone, null, <span className="text-[13px] font-semibold text-red-600">{formatCurrency(s.debt)}</span>)
        ),
      },
      absent: {
        title: x.absent,
        href: '/attendance',
        total: d.absent.total,
        rows: d.absent.items.map((s) =>
          personItem(
            s.id,
            `/students/${s.id}`,
            s.fullName,
            s.phone,
            [s.group, formatDate(s.lastDate), s.parentPhone ? `${x.parent}: ${s.parentPhone}` : null].filter(Boolean).join(' · '),
            <Badge color="amber">{fill(x.missed, { n: s.missed })}</Badge>
          )
        ),
      },
    }[list];

    return (
      <Card className="p-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold text-gray-900">{view.title}</h3>
          <Link href={view.href} className="whitespace-nowrap text-xs font-medium text-brand-600 hover:text-brand-700">
            {x.all}
          </Link>
        </div>
        {view.rows.length === 0 ? (
          <p className="rounded-xl bg-gray-50 py-6 text-center text-xs text-gray-400">{x.none}</p>
        ) : (
          <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto">{view.rows}</ul>
        )}
        {view.total > view.rows.length ? <p className="mt-2 text-[11px] text-gray-400">{fill(x.shown, { n: view.rows.length, total: view.total })}</p> : null}
      </Card>
    );
  }

  function leadItem(l: LeadRow) {
    return personItem(
      l.id,
      `/leads/${l.id}`,
      l.fullName,
      l.phone,
      [l.course?.name, l.nextContactAt ? formatDate(l.nextContactAt) : null].filter(Boolean).join(' · ') || null,
      <Badge color={STATUS_BADGE_COLORS[l.status]}>{tEnum('leadStatus', l.status)}</Badge>
    );
  }

  /** A person to call: name opens their card, the phone number dials. */
  function personItem(id: string, href: string, name: string, phone: string, note: string | null, right: ReactNode) {
    return (
      <li key={id} className="flex items-center gap-3 py-2">
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-3">
          <Avatar name={name} className="h-8 w-8" />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium text-gray-900">{name}</span>
            {note ? <span className="block truncate text-[11px] text-gray-400">{note}</span> : null}
          </span>
        </Link>
        {right}
        <a href={`tel:${phone}`} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-medium tabular-nums text-brand-700 hover:bg-brand-100">
          <Phone className="h-3.5 w-3.5" /> {phone}
        </a>
      </li>
    );
  }
}
