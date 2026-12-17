'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  Banknote,
  BookOpen,
  Clock,
  CreditCard,
  GraduationCap,
  Landmark,
  Megaphone,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  WalletCards,
  X,
} from 'lucide-react';
import type { PaymentMethod } from '@edu-crm/shared';
import { formatCurrency, formatDate, formatNumber, groupColorOf } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '@/components/ui';
import { FunnelBarChart } from '@/components/charts';
import { FINANCE_CHANGED_EVENT } from '@/components/finance/quick-money';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { RahbarDashboard } from '@/components/dashboard/rahbar-dashboard';
import { AdminDashboard } from '@/components/dashboard/admin-dashboard';
import { OperatorDashboard } from '@/components/dashboard/operator-dashboard';
import { L, MiniCalendar, dayKey } from '@/components/dashboard/mini-calendar';
import { QuickMoneyButtons } from '@/components/finance/quick-money';
import { FinanceCard, RoomsBoard, StudentsCard, type DashboardFinance, type DashboardRoom } from '@/components/dashboard/center-stats';

interface DashboardData {
  kpis: {
    totalStudents: number;
    activeStudents: number;
    newLeads: number;
    activeGroups: number;
    revenueToday: number;
    revenueMonth: number;
    revenueRange: number;
    totalDebt: number;
    totalRevenue: number;
    lessonsToday: number;
    paymentsToday: number;
    paymentsMonth: number;
    debtorsCount: number;
  };
  charts: {
    revenueByMonth: { month: string; value: number }[];
    revenueByDay: { day: string; value: number }[];
    revenueByMethod: { method: PaymentMethod; amount: number }[];
    newStudentsByMonth: { month: string; value: number }[];
    leadFunnel: Record<string, number>;
    conversionRate: number;
    attendanceRate: number;
  };
  lists: {
    upcomingLessons: {
      id: string; date: string; startTime: string; endTime: string;
      groupName: string; courseName?: string; teacherName?: string; roomName?: string;
    }[];
    recentPayments: { id: string; amount: number; method: PaymentMethod; paidAt: string; studentName: string; courseName?: string }[];
    recentLeads: { id: string; fullName: string; phone: string; status: string; courseName?: string; createdAt: string }[];
    rooms?: DashboardRoom[];
  };
  students?: { byStatus: Record<string, number>; newThisMonth: number };
  finance?: DashboardFinance | null;
}

const METHOD_ICONS: Record<string, ReactNode> = {
  CASH: <Banknote className="h-4 w-4" />,
  CARD: <CreditCard className="h-4 w-4" />,
  TRANSFER: <Landmark className="h-4 w-4" />,
  OTHER: <WalletCards className="h-4 w-4" />,
};
const METHOD_TONES: Record<string, string> = {
  CASH: 'bg-brand-50 text-brand-600',
  CARD: 'bg-sky-50 text-sky-600',
  TRANSFER: 'bg-violet-50 text-violet-600',
  OTHER: 'bg-amber-50 text-amber-600',
};
/** Compact amounts for tiles: 4 450 000 → "4.5 mln". */
function compact(value: number, lang: string): string {
  const mln = lang === 'en' ? 'M' : lang === 'ru' ? ' млн' : ' mln';
  const k = lang === 'en' ? 'K' : lang === 'ru' ? ' тыс.' : ' ming';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}${mln}`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}${k}`;
  return String(Math.round(value));
}

/** A lesson as GET /schedule returns it. */
interface CalendarLesson {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  topic: string | null;
  status: string;
  attendedCount: number;
  group: { id: string; name: string; color?: string | null; course: { id: string; name: string } | null; teacher: { id: string; fullName: string } | null };
  room: { id: string; name: string } | null;
}

interface FollowUpLead {
  id: string;
  fullName: string;
  phone: string;
  status: string;
  nextContactAt: string | null;
  course: { name: string } | null;
}

const LESSON_STATUS_TONES: Record<string, string> = {
  PLANNED: 'bg-sky-50 text-sky-600',
  COMPLETED: 'bg-brand-50 text-brand-600',
  CANCELLED: 'bg-red-50 text-red-500',
};

/**
 * Floating panel anchored to a calendar day: below it, or above when there is no
 * room. Closes on outside click, Escape, scroll or resize.
 */
function DayPopover({ anchor, onClose, children }: { anchor: DOMRect; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const WIDTH = 340;
  const MAX_H = 380;

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current?.contains(target)) return;
      // Clicking another calendar day re-anchors instead of closing.
      if (target.closest('[data-cal-day]')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onMove = (e: Event) => {
      // Scrolling inside the panel itself keeps it open.
      if (e.target instanceof Node && ref.current?.contains(e.target)) return;
      onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [onClose]);

  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const left = Math.min(Math.max(8, anchor.left + anchor.width / 2 - WIDTH / 2), vw - WIDTH - 8);
  const below = anchor.bottom + 8 + MAX_H <= vh || anchor.top < vh / 2;
  const arrowLeft = Math.min(Math.max(16, anchor.left + anchor.width / 2 - left), WIDTH - 16);

  return (
    <div
      ref={ref}
      role="dialog"
      className="fixed z-50 rounded-2xl border border-gray-100 bg-card p-4 shadow-popover"
      style={{
        left,
        width: WIDTH,
        ...(below ? { top: anchor.bottom + 8 } : { bottom: vh - anchor.top + 8 }),
      }}
    >
      <span
        aria-hidden
        className={clsx(
          'absolute h-3 w-3 rotate-45 border-gray-100 bg-card',
          below ? '-top-1.5 border-l border-t' : '-bottom-1.5 border-b border-r'
        )}
        style={{ left: arrowLeft - 6 }}
      />
      <div className="overflow-y-auto overflow-x-hidden pr-1" style={{ maxHeight: Math.min(MAX_H, below ? vh - anchor.bottom - 40 : anchor.top - 40) }}>
        {children}
      </div>
    </div>
  );
}

/** What is planned on the picked calendar day: lessons and lead follow-ups. */
function DayAgenda({
  title,
  lessons,
  followUps,
  loading,
  showFollowUps,
  onClose,
}: {
  title: string;
  lessons: CalendarLesson[];
  followUps: FollowUpLead[];
  loading: boolean;
  showFollowUps: boolean;
  onClose: () => void;
}) {
  const { t, tEnum } = useI18n();
  const empty = lessons.length === 0 && followUps.length === 0;

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-2 border-b border-gray-100 pb-3">
        <div className="min-w-0">
          <p className="text-[15px] font-bold text-gray-900">{title}</p>
          {!loading && !empty ? (
            <p className="text-[11px] text-gray-400">
              {t('dash.day.summary', { lessons: lessons.length, followUps: followUps.length })}
            </p>
          ) : null}
        </div>
        <button onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label={t('common.close')}>
          <X className="h-4 w-4" />
        </button>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
        </div>
      ) : empty ? (
        <p className="rounded-xl bg-gray-50 py-5 text-center text-xs text-gray-400">{t('dash.day.empty')}</p>
      ) : (
        <div className="space-y-4">
          {lessons.length > 0 ? (
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{t('dash.day.lessons')}</p>
              <ul className="space-y-2">
                {lessons.map((l) => (
                  <li key={l.id}>
                    <Link
                      href={l.group.id ? `/groups/${l.group.id}` : '/schedule'}
                      className="flex items-start gap-3 rounded-xl p-2 -mx-2 transition-colors hover:bg-gray-50"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: groupColorOf(l.group) }}>
                        <BookOpen className="h-[18px] w-[18px]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[13px] font-semibold text-gray-900">{l.group.name}</p>
                          <span className={clsx('shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium', LESSON_STATUS_TONES[l.status] ?? LESSON_STATUS_TONES.PLANNED)}>
                            {tEnum('lessonStatus', l.status)}
                          </span>
                        </div>
                        {l.group.course ? <p className="truncate text-[11px] text-gray-500">{l.group.course.name}</p> : null}
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px] text-gray-400">
                          <Clock className="h-3 w-3" /> {l.startTime}–{l.endTime}
                          {l.room ? <span>· {l.room.name}</span> : null}
                          {l.group.teacher ? <span>· {l.group.teacher.fullName}</span> : null}
                        </p>
                        {l.topic ? <p className="mt-0.5 truncate text-[11px] text-gray-500">{l.topic}</p> : null}
                        {l.status === 'COMPLETED' && l.attendedCount > 0 ? (
                          <p className="mt-0.5 text-[11px] text-brand-600">{t('dash.day.attended', { count: l.attendedCount })}</p>
                        ) : null}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {showFollowUps && followUps.length > 0 ? (
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{t('dash.day.followUps')}</p>
              <ul className="space-y-1">
                {followUps.map((lead) => {
                  const at = lead.nextContactAt ? new Date(lead.nextContactAt) : null;
                  return (
                    <li key={lead.id}>
                      <Link href={`/leads/${lead.id}`} className="-mx-2 flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-gray-50">
                        <Avatar name={lead.fullName} className="h-8 w-8" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-gray-900">{lead.fullName}</p>
                          <p className="truncate text-[11px] text-gray-400">
                            {[at ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : null, lead.phone, lead.course?.name]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <Badge color={STATUS_BADGE_COLORS[lead.status]}>{tEnum('leadStatus', lead.status)}</Badge>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  icon,
  tone,
  href,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: ReactNode;
  tone: string;
  href: string;
}) {
  return (
    <Link href={href} className="group" title={sub}>
      <Card className="flex h-full items-center gap-3 px-3.5 py-3 transition-shadow group-hover:shadow-popover">
        <div className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', tone)}>{icon}</div>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold leading-tight text-gray-900">{value}</p>
          <p className="truncate text-[11px] text-gray-400">{label}</p>
        </div>
      </Card>
    </Link>
  );
}

function SeeAll({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="whitespace-nowrap text-xs font-medium text-brand-600 hover:text-brand-700">
      {label}
    </Link>
  );
}

function ClassicDashboard() {
  const { can } = useAuth();
  const { t, tEnum, lang } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<DashboardData>('/dashboard?range=month');
  // Income / expense recorded from the top bar → refresh the numbers here.
  useEffect(() => {
    const onChange = () => void refetch();
    window.addEventListener(FINANCE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(FINANCE_CHANGED_EVENT, onChange);
  }, [refetch]);
  const loc = L[lang];

  // ── Calendar: month shown, picked day, and what is planned on it ──
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  const [popover, setPopover] = useState<{ rect: DOMRect } | null>(null);
  const canSchedule = can('schedule.read');
  const canLeads = can('leads.read');

  // Lessons of the visible month (Lesson.date is a calendar day, so plain YYYY-MM-DD bounds).
  const monthFrom = dayKey(cursor);
  const monthTo = dayKey(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
  const monthLessons = useApiQuery<CalendarLesson[]>(
    canSchedule ? `/schedule?from=${monthFrom}&to=${monthTo}` : null
  );

  // Lead follow-ups planned on the picked day (nextContactAt is a timestamp → local day bounds).
  const [sy, sm, sd] = selected.split('-').map(Number);
  const followUpPath = canLeads
    ? `/leads?limit=20&sortBy=createdAt&nextContactFrom=${encodeURIComponent(new Date(sy, sm - 1, sd).toISOString())}&nextContactTo=${encodeURIComponent(new Date(sy, sm - 1, sd + 1).toISOString())}`
    : null;
  const followUps = useApiQuery<FollowUpLead[]>(followUpPath);

  const marked = useMemo(() => {
    const m = new Map<string, number>();
    const source: { date: string }[] = canSchedule ? monthLessons.data ?? [] : data?.lists.upcomingLessons ?? [];
    for (const l of source) {
      const k = String(l.date).slice(0, 10);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [canSchedule, monthLessons.data, data]);

  const dayLessons = useMemo(() => {
    if (canSchedule) return (monthLessons.data ?? []).filter((l) => String(l.date).slice(0, 10) === selected);
    // Without schedule access fall back to the dashboard's upcoming list.
    return (data?.lists.upcomingLessons ?? [])
      .filter((l) => String(l.date).slice(0, 10) === selected)
      .map<CalendarLesson>((l) => ({
        id: l.id,
        date: l.date,
        startTime: l.startTime,
        endTime: l.endTime,
        topic: null,
        status: 'PLANNED',
        attendedCount: 0,
        group: { id: '', name: l.groupName, course: l.courseName ? { id: '', name: l.courseName } : null, teacher: l.teacherName ? { id: '', fullName: l.teacherName } : null },
        room: l.roomName ? { id: '', name: l.roomName } : null,
      }));
  }, [canSchedule, monthLessons.data, data, selected]);

  const selectedTitle =
    selected === dayKey(new Date())
      ? `${t('dash.day.today')}, ${sd} ${loc.months[sm - 1]}`
      : `${sd} ${loc.months[sm - 1]} ${sy}`;

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
        <Skeleton className="h-[600px] rounded-2xl" />
      </div>
    );
  }
  if (error || !data) {
    return <EmptyState title={t('dash.empty.loadError')} description={error ?? undefined} />;
  }

  const { kpis, charts, lists } = data;
  const funnel = Object.entries(charts.leadFunnel).map(([status, count]) => ({
    label: tEnum('leadStatus', status),
    count,
  }));


  const methodTotal = charts.revenueByMethod.reduce((s, m) => s + m.amount, 0);
  const methods = (['CASH', 'CARD', 'TRANSFER', 'OTHER'] as PaymentMethod[])
    .map((method) => ({ method, amount: charts.revenueByMethod.find((m) => m.method === method)?.amount ?? 0 }))
    .filter((m) => m.amount > 0 || m.method !== 'OTHER');
  const canMoney = can('payments.read');
  // Income/expense chart: full data when expenses are visible, otherwise income only (from the revenue series).
  const financeView: DashboardFinance | null =
    data.finance ??
    (canMoney
      ? {
          incomeMonth: kpis.revenueMonth,
          expenseMonth: null,
          byDay: (charts.revenueByDay ?? []).map((d) => ({ day: d.day, income: d.value, expense: 0 })),
          byMonth: charts.revenueByMonth.slice(-6).map((m) => ({ month: m.month, income: m.value, expense: 0 })),
        }
      : null);
  const canDebts = can('debts.read');

  return (
    <div className="space-y-4">
      {/* the money buttons live on this page, not in the top bar */}
      <div className="flex flex-wrap gap-2"><QuickMoneyButtons /></div>
      {/* ── Top: KPIs + income/expenses | calendar + students — all visible without scrolling ── */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <div className={clsx('grid grid-cols-2 gap-3', canMoney ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
            <StatCard label={t('dash.stat.students')} value={formatNumber(kpis.totalStudents)} sub={`${kpis.activeStudents} ${t('dash.kpi.activeStudents')}`} icon={<GraduationCap className="h-[18px] w-[18px]" />} tone="bg-orange-50 text-orange-500" href="/students" />
            <StatCard label={t('dash.kpi.newLeads')} value={formatNumber(kpis.newLeads)} sub={t('dash.kpi.inRange')} icon={<Megaphone className="h-[18px] w-[18px]" />} tone="bg-sky-50 text-sky-500" href="/leads" />
            <StatCard label={t('dash.kpi.activeGroups')} value={formatNumber(kpis.activeGroups)} sub={t('dash.kpi.currentlyRunning')} icon={<Users className="h-[18px] w-[18px]" />} tone="bg-pink-50 text-pink-500" href="/groups" />
            {canMoney ? (
              <StatCard label={t('dash.stat.revenue')} value={compact(kpis.revenueMonth, lang)} sub={t('dash.payCount', { count: kpis.paymentsMonth })} icon={<TrendingUp className="h-[18px] w-[18px]" />} tone="bg-brand-50 text-brand-500" href="/payments" />
            ) : null}
          </div>
          {financeView ? (
            <div className="min-w-0 flex-1">
              <FinanceCard finance={financeView} chartHeight={190} />
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="min-w-0 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-gray-900">{t('dash.calendar.title')}</h3>
              <SeeAll href="/schedule" label={t('dash.lists.viewSchedule')} />
            </div>
            <MiniCalendar
              marked={marked}
              lang={lang}
              cursor={cursor}
              onCursor={(d) => {
                setPopover(null);
                setCursor(d);
              }}
              selected={selected}
              onSelect={(key, d, el) => {
                setSelected(key);
                setPopover({ rect: el.getBoundingClientRect() });
                if (d.getMonth() !== cursor.getMonth() || d.getFullYear() !== cursor.getFullYear()) {
                  setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
                }
              }}
            />
          </Card>
          {data.students ? (
            <div className="min-w-0 flex-1">
              <StudentsCard byStatus={data.students.byStatus} newThisMonth={data.students.newThisMonth} intake={charts.newStudentsByMonth} />
            </div>
          ) : null}
        </div>
      </div>
      {/* Picked day: pops up next to the clicked date */}
      {popover ? (
        <DayPopover anchor={popover.rect} onClose={() => setPopover(null)}>
          <DayAgenda
            title={selectedTitle}
            lessons={dayLessons}
            followUps={followUps.data ?? []}
            loading={(canSchedule && monthLessons.loading && !monthLessons.data) || (canLeads && followUps.loading && !followUps.data)}
            showFollowUps={canLeads}
            onClose={() => setPopover(null)}
          />
        </DayPopover>
      ) : null}


      {/* ── Rooms: occupancy, teachers, groups, live status ── */}
      {lists.rooms ? <RoomsBoard rooms={lists.rooms} canEdit={can('settings.manage')} onChanged={() => void refetch()} /> : null}

      {/* ── Payments + quick stats ── */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {canMoney ? (
        <Card className="min-w-0 xl:col-span-2">
          <CardHeader
            title={t('dash.lists.recentPayments')}
            subtitle={t('dash.lists.recentPaymentsSub')}
            action={<SeeAll href="/payments" label={t('dash.lists.allPayments')} />}
          />
          {lists.recentPayments.length === 0 ? (
            <EmptyState title={t('dash.lists.noPayments')} icon={<CreditCard className="h-6 w-6" />} />
          ) : (
            <div className="overflow-x-auto px-5 pb-4">
              <table className="w-full min-w-[600px] border-separate border-spacing-0 text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-gray-500">
                    <th className="rounded-l-xl bg-gray-50 px-4 py-2.5 font-medium">{t('dash.table.student')}</th>
                    <th className="bg-gray-50 px-4 py-2.5 font-medium">{t('dash.table.date')}</th>
                    <th className="bg-gray-50 px-4 py-2.5 font-medium">{t('dash.table.time')}</th>
                    <th className="bg-gray-50 px-4 py-2.5 font-medium">{t('dash.table.method')}</th>
                    <th className="rounded-r-xl bg-gray-50 px-4 py-2.5 text-right font-medium">{t('dash.table.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lists.recentPayments.map((p) => {
                    const d = new Date(p.paidAt);
                    return (
                      <tr key={p.id}>
                        <td className="border-b border-gray-100 px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar name={p.studentName} className="h-8 w-8" />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-gray-900">{p.studentName}</p>
                              <p className="truncate text-[11px] text-gray-400">{p.courseName ?? '—'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="border-b border-gray-100 px-4 py-3 text-gray-600">{formatDate(p.paidAt)}</td>
                        <td className="border-b border-gray-100 px-4 py-3 text-gray-600">
                          {String(d.getHours()).padStart(2, '0')}:{String(d.getMinutes()).padStart(2, '0')}
                        </td>
                        <td className="border-b border-gray-100 px-4 py-3">
                          <span className={clsx('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium', METHOD_TONES[p.method] ?? METHOD_TONES.OTHER)}>
                            {tEnum('paymentMethod', p.method)}
                          </span>
                        </td>
                        <td className="border-b border-gray-100 px-4 py-3 text-right font-semibold text-gray-900">{formatCurrency(p.amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        ) : null}

        <Card className={clsx('p-5', !canMoney && 'xl:col-span-3')}>
          <h3 className="text-[15px] font-semibold text-gray-900">{t('dash.quick.title')}</h3>
          {canMoney ? <p className="mt-0.5 text-xs text-gray-400">{t('dash.methods.subtitle')}</p> : null}

          {canMoney ? (
          <ul className="mt-4 space-y-3">
            {methods.map((m) => {
              const pct = methodTotal > 0 ? Math.round((m.amount / methodTotal) * 100) : 0;
              return (
                <li key={m.method} className="flex items-center gap-3">
                  <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', METHOD_TONES[m.method] ?? METHOD_TONES.OTHER)}>
                    {METHOD_ICONS[m.method] ?? METHOD_ICONS.OTHER}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="truncate font-medium text-gray-700">{tEnum('paymentMethod', m.method)}</span>
                      <span className="shrink-0 font-semibold text-gray-900">{compact(m.amount, lang)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          ) : null}

          {canDebts ? (
          <div className="mt-5 rounded-xl bg-red-50 p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-red-600">
              <Wallet className="h-4 w-4" /> {t('dash.debts.title')}
            </div>
            <p className="mt-1 text-xl font-semibold text-red-600">{formatCurrency(kpis.totalDebt)}</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-[11px] text-red-500/80">{t('dash.debts.meta', { count: kpis.debtorsCount })}</p>
              <SeeAll href="/debts" label={t('dash.debts.view')} />
            </div>
          </div>
          ) : null}

          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-gray-50 p-3">
              <UserCheck className="h-4 w-4 text-brand-500" />
              <p className="mt-1.5 text-lg font-semibold text-gray-900">{charts.attendanceRate}%</p>
              <p className="text-[11px] text-gray-400">{t('dash.kpi.attendanceRate')}</p>
            </div>
            <div className="rounded-xl bg-gray-50 p-3">
              <Megaphone className="h-4 w-4 text-sky-500" />
              <p className="mt-1.5 text-lg font-semibold text-gray-900">{charts.conversionRate}%</p>
              <p className="text-[11px] text-gray-400">{t('dash.kpi.conversion')}</p>
            </div>
          </div>
        </Card>
      </div>

      {/* ── Leads ── */}
      {can('leads.read') ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title={t('dash.lists.recentLeads')} action={<SeeAll href="/leads" label={t('dash.lists.openCrm')} />} />
            {lists.recentLeads.length === 0 ? (
              <EmptyState title={t('dash.lists.noLeads')} description={t('dash.lists.noLeadsHint')} />
            ) : (
              <ul className="space-y-1 px-3 pb-4">
                {lists.recentLeads.map((l) => (
                  <li key={l.id}>
                    <Link href={`/leads/${l.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-gray-50">
                      <Avatar name={l.fullName} className="h-9 w-9" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-gray-900">{l.fullName}</p>
                        <p className="truncate text-[11px] text-gray-400">{[l.phone, l.courseName].filter(Boolean).join(' · ')}</p>
                      </div>
                      <Badge color={STATUS_BADGE_COLORS[l.status]}>{tEnum('leadStatus', l.status)}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title={t('dash.lists.pipeline')} subtitle={`${charts.conversionRate}% ${t('dash.lists.ofAllLeads')}`} />
            <div className="p-4 pt-2">
              <FunnelBarChart data={funnel} />
            </div>
          </Card>
        </div>
      ) : null}

    </div>
  );
}

/** Operator and the legacy roles merged into it (former call center, cashier). */
const OPERATOR_ROLES = ['OPERATOR', 'CALL_CENTER', 'CASHIER'];

/** Rahbar, Admin and Operator have their own overviews; everybody else keeps the classic one. */
export default function DashboardPage() {
  const { user } = useAuth();
  if (user && OPERATOR_ROLES.includes(user.role)) return <OperatorDashboard />;
  if (user?.role === 'ORG_ADMIN') return <RahbarDashboard />;
  return user?.role === 'MANAGER' ? <AdminDashboard /> : <ClassicDashboard />;
}
