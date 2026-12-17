'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Check, DoorOpen, GraduationCap, Pencil, Users, Wallet, X } from 'lucide-react';
import { api } from '@/lib/api';
import { stageSurface } from '@/components/dashboard/lead-overview';
import { PanelHead } from '@/components/dashboard/panel-head';
import { useToast } from '@/components/toast';
import { formatCurrency, groupColorOf } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { Card } from '@/components/ui';
import { IncomeExpenseChart } from '@/components/charts';

export interface DashboardRoom {
  id: string;
  name: string;
  capacity: number | null;
  students: number;
  teachers: string[];
  groups: {
    id: string;
    name: string;
    color?: string | null;
    courseName?: string;
    teacherName?: string;
    students: number;
    days: number[];
    startTime: string;
    endTime: string;
  }[];
  lessonsToday: number;
  now: { groupId: string; groupName: string; startTime: string; endTime: string } | null;
  next: { groupName: string; startTime: string } | null;
}

export interface DashboardFinance {
  incomeMonth: number;
  /** null = viewer may not see expenses */
  expenseMonth: number | null;
  byMonth: { month: string; income: number; expense: number }[];
  byDay: { day: string; income: number; expense: number }[];
}

const MONTHS_SHORT = {
  uz: ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ru: ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'],
};
const DAYS_SHORT = {
  uz: ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'],
  en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
  ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
};

function compact(value: number, lang: string): string {
  const mln = lang === 'en' ? 'M' : lang === 'ru' ? ' млн' : ' mln';
  const k = lang === 'en' ? 'K' : lang === 'ru' ? ' тыс.' : ' ming';
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}${mln}`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}${k}`;
  return `${sign}${Math.round(abs)}`;
}

const STATUS_STYLES: Record<string, { bar: string; dot: string }> = {
  ACTIVE: { bar: 'bg-brand-500', dot: 'bg-brand-500' },
  FROZEN: { bar: 'bg-sky-400', dot: 'bg-sky-400' },
  GRADUATED: { bar: 'bg-violet-400', dot: 'bg-violet-400' },
  LEFT: { bar: 'bg-red-400', dot: 'bg-red-400' },
};

/** Students: how many, in which state, how many joined this month and the 6-month intake. */
export function StudentsCard({
  byStatus,
  newThisMonth,
  intake,
}: {
  byStatus: Record<string, number>;
  newThisMonth: number;
  intake: { month: string; value: number }[];
}) {
  const { t, tEnum, lang } = useI18n();
  const statuses = ['ACTIVE', 'FROZEN', 'GRADUATED', 'LEFT'];
  const total = statuses.reduce((s, k) => s + (byStatus[k] ?? 0), 0);
  const last6 = intake.slice(-6);
  const maxIntake = Math.max(...last6.map((m) => m.value), 1);
  const months = MONTHS_SHORT[lang];

  return (
    <Card className="flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-gray-900">{t('dash.students.title')}</h3>
          <p className="mt-0.5 text-xs text-gray-400">{t('dash.students.subtitle')}</p>
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-orange-500">
          <GraduationCap className="h-[18px] w-[18px]" />
        </span>
      </div>

      <div className="mt-3 flex items-end gap-4">
        <div>
          <p className="text-2xl font-bold leading-none text-gray-900">{total}</p>
          <p className="mt-1 text-[11px] text-gray-400">{t('dash.students.total')}</p>
        </div>
        <span className="mb-0.5 inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-600">
          <ArrowUpRight className="h-3 w-3" /> {t('dash.students.newMonth', { count: newThisMonth })}
        </span>
      </div>

      {/* Stacked status bar */}
      <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-gray-100">
        {statuses.map((s) =>
          byStatus[s] ? (
            <div key={s} className={STATUS_STYLES[s].bar} style={{ width: `${((byStatus[s] ?? 0) / Math.max(total, 1)) * 100}%` }} />
          ) : null
        )}
      </div>
      <ul className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1">
        {statuses.map((s) => (
          <li key={s} className="flex items-center justify-between gap-2 text-[12px]">
            <span className="flex items-center gap-1.5 text-gray-500">
              <span className={clsx('h-2 w-2 rounded-full', STATUS_STYLES[s].dot)} />
              {tEnum('studentStatus', s)}
            </span>
            <span className="font-semibold text-gray-900">{byStatus[s] ?? 0}</span>
          </li>
        ))}
      </ul>

      {/* New students per month */}
      <div className="mt-auto pt-3">
        <p className="mb-1.5 text-[11px] font-medium text-gray-400">{t('dash.students.intake')}</p>
        <div className="flex h-12 items-end gap-2">
          {last6.map((m) => {
            const monthIdx = Number(m.month.split('-')[1]) - 1;
            return (
              <div key={m.month} className="group flex flex-1 flex-col items-center gap-1" title={`${months[monthIdx]}: ${m.value}`}>
                <span className="text-[10px] font-semibold text-gray-500 opacity-0 transition-opacity group-hover:opacity-100">{m.value}</span>
                <div
                  className="w-full rounded-md bg-orange-200 transition-colors group-hover:bg-orange-400"
                  style={{ height: `${Math.max(4, (m.value / maxIntake) * 26)}px` }}
                />
                <span className="text-[10px] text-gray-400">{months[monthIdx]}</span>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

/**
 * Income vs expenses: this month's totals and a two-line chart (weekly by day,
 * or monthly for the last 6 months). `expenseMonth === null` = the viewer may
 * not see expenses: only the income line and tile are shown.
 */
export function FinanceCard({ finance, chartHeight = 230 }: { finance: DashboardFinance; chartHeight?: number }) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const showExpenses = finance.expenseMonth !== null;
  const expenseMonth = finance.expenseMonth ?? 0;
  const profit = finance.incomeMonth - expenseMonth;
  const months = MONTHS_SHORT[lang];
  const days = DAYS_SHORT[lang];

  const chartData =
    mode === 'week'
      ? finance.byDay.map((d) => {
          const date = new Date(`${d.day}T00:00:00Z`);
          return { label: `${days[date.getUTCDay()]} ${date.getUTCDate()}`, income: d.income, expense: d.expense };
        })
      : finance.byMonth.map((m) => ({ label: months[Number(m.month.split('-')[1]) - 1], income: m.income, expense: m.expense }));

  const tiles = [
    { key: 'income', label: t('dash.finance.income'), value: finance.incomeMonth, icon: <ArrowDownRight className="h-3.5 w-3.5" />, tone: 'bg-brand-50 text-brand-600' },
    ...(showExpenses
      ? [
          { key: 'expense', label: t('dash.finance.expense'), value: expenseMonth, icon: <ArrowUpRight className="h-3.5 w-3.5" />, tone: 'bg-red-50 text-red-500' },
          {
            key: 'profit',
            label: t('dash.finance.profit'),
            value: profit,
            icon: <Wallet className="h-3.5 w-3.5" />,
            tone: profit >= 0 ? 'bg-sky-50 text-sky-600' : 'bg-amber-50 text-amber-600',
          },
        ]
      : []),
  ];

  return (
    <Card className="flex h-full min-w-0 flex-col p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-gray-900">{t(showExpenses ? 'dash.finance.title' : 'dash.activity.title')}</h3>
          <p className="mt-0.5 text-xs text-gray-400">{t('dash.finance.thisMonth')}</p>
        </div>
        <div className="flex rounded-lg border border-gray-100 p-0.5">
          {(['week', 'month'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={clsx(
                'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                mode === m ? 'bg-primary text-primary-fg shadow-sm' : 'text-gray-500 hover:text-gray-900'
              )}
            >
              {t(m === 'week' ? 'dash.chart.weekly' : 'dash.chart.monthly')}
            </button>
          ))}
        </div>
      </div>

      {/* This month: compact totals */}
      <div className={clsx('mt-3 grid gap-2', showExpenses ? 'grid-cols-3' : 'grid-cols-1 sm:max-w-[220px]')}>
        {tiles.map((tile) => (
          <div key={tile.key} className={clsx('rounded-xl px-3 py-2', tile.tone.split(' ')[0])}>
            <p className={clsx('flex items-center gap-1 text-[11px] font-medium', tile.tone.split(' ')[1])}>
              {tile.icon} {tile.label}
            </p>
            <p className="truncate text-base font-bold text-gray-900" title={formatCurrency(tile.value)}>
              {compact(tile.value, lang)}
            </p>
          </div>
        ))}
      </div>

      {/* Two lines: income (green) and expenses (red) */}
      <div className="mt-3 flex items-center gap-4 text-[11px] text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-emerald-500" /> {t('dash.finance.income')}
        </span>
        {showExpenses ? (
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-red-500" /> {t('dash.finance.expense')}
          </span>
        ) : null}
        {showExpenses ? (
          <Link href="/expenses" className="ml-auto whitespace-nowrap text-xs font-medium text-brand-600 hover:text-brand-700">
            {t('dash.finance.open')}
          </Link>
        ) : null}
      </div>
      {/* Fills the card's remaining height (min = chartHeight), so the card matches its neighbours. */}
      <div className="relative -mx-2 mt-1 flex-1" style={{ minHeight: chartHeight }}>
        <div className="absolute inset-0">
        <IncomeExpenseChart
          data={showExpenses ? chartData : chartData.map((d) => ({ ...d, expense: 0 }))}
          incomeLabel={t('dash.finance.income')}
          expenseLabel={t('dash.finance.expense')}
          height="100%"
        />
        </div>
      </div>
    </Card>
  );
}

/** Full room card: occupancy, teachers, groups, live status (shown on hover over a room tile). */
function RoomDetail({ room: r, canEdit, onChanged }: { room: DashboardRoom; canEdit: boolean; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const days = DAYS_SHORT[lang];
  const cap = r.capacity ?? 0;
  // Capacity is per lesson: compare with the largest group that uses the room.
  const biggest = Math.max(0, ...r.groups.map((g) => g.students));
  const fill = cap > 0 ? Math.min(100, Math.round((biggest / cap) * 100)) : 0;

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <RoomName room={r} canEdit={canEdit} onChanged={onChanged} />
          <p className="text-[11px] text-gray-400">
            {cap ? t('dash.rooms.capacity', { count: cap }) : t('dash.rooms.noCapacity')} · {t('dash.rooms.lessonsToday', { count: r.lessonsToday })}
          </p>
        </div>
        {r.now ? (
          <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-[10.5px] font-semibold text-primary-fg">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> {t('dash.rooms.busy')}
          </span>
        ) : (
          <span className="shrink-0 rounded-md bg-gray-100 px-2.5 py-1 text-[10.5px] font-semibold text-gray-500">{t('dash.rooms.free')}</span>
        )}
      </div>

      {r.now ? (
        <p className="mt-2 truncate text-[12px] text-brand-700">
          {t('dash.rooms.nowLesson', { group: r.now.groupName, from: r.now.startTime, to: r.now.endTime })}
        </p>
      ) : r.next ? (
        <p className="mt-2 truncate text-[12px] text-gray-500">{t('dash.rooms.nextLesson', { group: r.next.groupName, time: r.next.startTime })}</p>
      ) : null}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-gray-50 px-3 py-2">
          <p className="flex items-center gap-1 text-[10.5px] text-gray-400"><GraduationCap className="h-3 w-3" /> {t('dash.rooms.students')}</p>
          <p className="text-lg font-bold leading-tight text-gray-900">{r.students}</p>
        </div>
        <div className="rounded-xl bg-gray-50 px-3 py-2">
          <p className="flex items-center gap-1 text-[10.5px] text-gray-400"><Users className="h-3 w-3" /> {t('dash.rooms.groups')}</p>
          <p className="text-lg font-bold leading-tight text-gray-900">{r.groups.length}</p>
        </div>
      </div>

      {cap ? (
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[10.5px] text-gray-400">
            <span>{t('dash.rooms.fill')}</span>
            <span className="font-semibold text-gray-600">{biggest}/{cap}</span>
          </div>
          <div className="h-1.5 rounded-full bg-gray-100">
            <div
              className={clsx('h-full rounded-full', fill >= 90 ? 'bg-red-400' : fill >= 70 ? 'bg-amber-400' : 'bg-brand-500')}
              style={{ width: `${fill}%` }}
            />
          </div>
        </div>
      ) : null}

      {r.teachers.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {r.teachers.map((name) => (
            <span key={name} className="rounded-md bg-violet-50 px-2 py-0.5 text-[10.5px] font-medium text-violet-600">
              {name}
            </span>
          ))}
        </div>
      ) : null}

      {r.groups.length ? (
        <ul className="mt-3 space-y-1 border-t border-gray-100 pt-3">
          {r.groups.map((g) => (
            <li key={g.id}>
              <Link href={`/groups/${g.id}`} className="-mx-1.5 flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-[12px] hover:bg-gray-50">
                <span className="flex min-w-0 items-start gap-2">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: groupColorOf(g) }} aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-gray-800">{g.name}</span>
                    <span className="block truncate text-[10.5px] text-gray-400">
                      {g.days.map((d) => days[d]).join(', ')} · {g.startTime}–{g.endTime}
                      {g.teacherName ? ` · ${g.teacherName}` : ''}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-gray-600">{g.students}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 border-t border-gray-100 pt-3 text-[11px] text-gray-400">{t('dash.rooms.noGroups')}</p>
      )}
    </div>
  );
}

/** Floating full room card under (or, at the foot of the screen, over) the hovered tile. */
function RoomHoverCard({
  anchor,
  onEnter,
  onLeave,
  onClose,
  children,
}: {
  anchor: DOMRect;
  onEnter: () => void;
  onLeave: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const WIDTH = 340;
  // the card's full height, to know whether it fits below
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (ref.current) setHeight(ref.current.scrollHeight);
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const vw = window.innerWidth;
  const GAP = 10;
  // Under its own tile, or over it when the screen ends below. A card taller than both gaps
  // lies across its tile, so that all of it is on the screen; the rooms beside stay in view.
  const vh = window.innerHeight;
  const maxHeight = vh - 16;
  const size = Math.min(height, maxHeight);
  const screenTop =
    anchor.bottom + GAP + size <= vh - 8 ? anchor.bottom + GAP : anchor.top - GAP - size >= 8 ? anchor.top - GAP - size : Math.max(8, vh - 8 - size);
  const left = Math.min(Math.max(8, anchor.left), Math.max(8, vw - WIDTH - 8)) + window.scrollX;
  const top = screenTop + window.scrollY;

  // On <body>: inside a frosted block "fixed" would count from the block, and the blocks below would cover it.
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="absolute z-50 overflow-y-auto rounded-2xl border border-gray-100 bg-card p-4 shadow-popover animate-fade-in"
      style={{ left, top, width: WIDTH, maxHeight }}
    >
      {children}
    </div>,
    document.body
  );
}

const GAP = 12;
const LOW = 72;

/**
 * How the tiles share a board of a given size: columns for their number, then more
 * columns (narrower tiles) while the rows would not fit, and as many group lines
 * as a tile of the resulting height holds.
 */
function useTileFit(count: number, active: boolean) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!el || !active) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, active]);

  if (!active || !size || !count) return { ref: setEl, cols: 0, row: 0, lines: 3 };
  const fitting = (min: number) => Math.max(1, Math.floor((size.w + GAP) / (min + GAP)));
  // a few rooms still keep a third of the width each, so one room is not stretched across everything
  let cols = Math.min(Math.max(count, 3), fitting(200));
  const rows = () => Math.ceil(count / cols);
  while (rows() * (LOW + GAP) - GAP > size.h && cols < fitting(120)) cols += 1;
  const row = Math.max(LOW, Math.floor((size.h - GAP * (rows() - 1)) / rows()));
  // 46px is the name and the padding, 30px one group, 16px the "more" line
  const lines = Math.max(0, Math.floor((row - 46 - 16) / 30));
  return { ref: setEl, cols, row, lines };
}

/**
 * Rooms: a grid of small square tiles (name, live status and each group's
 * course · teacher · time). Hovering a tile shows the full room card.
 */
/** `accent`: dress the board in that colour, with a raised icon (the Admin's page). `fill`: take the whole height given, with long tiles. */
export function RoomsBoard({ rooms, canEdit, onChanged, accent, fill = false, action }: { rooms: DashboardRoom[]; canEdit: boolean; onChanged: () => void; accent?: string; fill?: boolean; action?: ReactNode }) {
  const { t } = useI18n();
  const totalStudents = rooms.reduce((s, r) => s + r.students, 0);
  const busyNow = rooms.filter((r) => r.now).length;
  const [hover, setHover] = useState<{ id: string; rect: DOMRect } | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout>>();
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();

  const cancelClose = () => clearTimeout(closeTimer.current);
  const scheduleClose = () => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setHover(null), 180);
  };
  const close = useCallback(() => {
    clearTimeout(openTimer.current);
    setHover(null);
  }, []);
  const show = (id: string, el: HTMLElement, delay: number) => {
    cancelClose();
    clearTimeout(openTimer.current);
    const open = () => setHover({ id, rect: el.getBoundingClientRect() });
    if (delay) openTimer.current = setTimeout(open, delay);
    else open();
  };
  useEffect(() => () => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
  }, []);

  const hovered = hover ? rooms.find((r) => r.id === hover.id) : undefined;
  const fit = useTileFit(rooms.length, fill);

  return (
    <div
      className={clsx(accent ? 'rounded-3xl border bg-card/80 shadow-card backdrop-blur-xl' : 'rounded-2xl border border-gray-100 bg-card p-5 shadow-card dark:border-transparent', fill && 'flex min-h-0 flex-1 flex-col')}
      style={accent ? stageSurface(accent) : undefined}
    >
      {accent ? (
        <PanelHead
          color={accent}
          icon={<DoorOpen className="h-4 w-4" />}
          title={t('dash.rooms.title')}
          info={`${t('dash.rooms.summary', { rooms: rooms.length, students: totalStudents, busy: busyNow })} · ${t('dash.rooms.hoverHint')}`}
          aside={
            <>
              <Link href="/schedule" className="whitespace-nowrap text-xs font-bold text-brand-600 hover:text-brand-700">
                {t('dash.lists.viewSchedule')}
              </Link>
              {action}
            </>
          }
        />
      ) : null}
      <div className={clsx(accent && (fill ? 'flex min-h-0 flex-1 flex-col p-3' : 'p-4'))}>
      <div className={clsx('mb-4 flex flex-wrap items-start justify-between gap-3', accent && 'hidden')}>
        <div>
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-gray-900">
            <DoorOpen className="h-[18px] w-[18px] text-brand-500" />
            {t('dash.rooms.title')}
          </h3>
          <p className="mt-0.5 text-xs text-gray-400">
            {t('dash.rooms.summary', { rooms: rooms.length, students: totalStudents, busy: busyNow })} · {t('dash.rooms.hoverHint')}
          </p>
        </div>
        <Link href="/schedule" className="whitespace-nowrap text-xs font-medium text-brand-600 hover:text-brand-700">
          {t('dash.lists.viewSchedule')}
        </Link>
      </div>

      {rooms.length === 0 ? (
        <p className="rounded-xl bg-gray-50 py-6 text-center text-xs text-gray-400">{t('dash.rooms.empty')}</p>
      ) : (
        <div
          ref={fit.ref}
          className={clsx('grid gap-3', fill ? 'min-h-0 flex-1 content-start overflow-y-auto' : 'grid-cols-[repeat(auto-fill,minmax(165px,1fr))]')}
          style={fill && fit.cols ? { gridTemplateColumns: `repeat(${fit.cols}, minmax(0, 1fr))`, gridAutoRows: `${fit.row}px` } : undefined}
        >
          {rooms.map((r) => {
            const shown = r.groups.slice(0, fill ? fit.lines : 3);
            const more = r.groups.length - shown.length;
            const active = hover?.id === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onMouseEnter={(e) => show(r.id, e.currentTarget, 120)}
                onMouseLeave={scheduleClose}
                onFocus={(e) => show(r.id, e.currentTarget, 0)}
                onClick={(e) => (active ? close() : show(r.id, e.currentTarget, 0))}
                aria-expanded={active}
                className={clsx(
                  !fill && 'aspect-square',
                  'flex min-w-0 flex-col overflow-hidden rounded-xl border p-2.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-card focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400',
                  r.now ? 'border-brand-300 bg-brand-50/60' : 'border-gray-100 bg-card',
                  active && 'ring-2 ring-brand-300'
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <p className="truncate text-[13px] font-bold text-gray-900">{r.name}</p>
                  <span
                    className={clsx('h-2 w-2 shrink-0 rounded-full', r.now ? 'animate-pulse bg-brand-500' : 'bg-gray-300')}
                    title={r.now ? t('dash.rooms.busy') : t('dash.rooms.free')}
                  />
                </div>
                {r.groups.length ? (
                  <ul className="mt-1.5 min-h-0 flex-1 space-y-1.5">
                    {shown.map((g) => (
                      <li key={g.id} className="flex min-w-0 gap-1.5">
                        <span className="mt-[3px] h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: groupColorOf(g) }} aria-hidden />
                        <span className="min-w-0">
                          <span className="block truncate text-[11px] font-semibold leading-tight text-gray-800">{g.courseName ?? g.name}</span>
                          <span className="block truncate text-[10px] leading-tight text-gray-400">
                            {g.startTime}–{g.endTime}
                            {g.teacherName ? ` · ${g.teacherName}` : ''}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 flex-1 text-[10.5px] text-gray-400">{t('dash.rooms.noGroups')}</p>
                )}
                {more > 0 ? <p className="mt-1 truncate text-[10px] font-semibold text-brand-600">{shown.length ? t('dash.rooms.more', { count: more }) : `${t('dash.rooms.groups')}: ${more}`}</p> : null}
              </button>
            );
          })}
        </div>
      )}

      {hover && hovered ? (
        <RoomHoverCard anchor={hover.rect} onEnter={cancelClose} onLeave={scheduleClose} onClose={close}>
          <RoomDetail room={hovered} canEdit={canEdit} onChanged={onChanged} />
        </RoomHoverCard>
      ) : null}
      </div>
    </div>
  );
}

/** Room title; admins can rename it in place (PATCH /rooms/:id). */
function RoomName({ room, canEdit, onChanged }: { room: DashboardRoom; canEdit: boolean; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(room.name);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const name = value.trim();
    if (!name || name === room.name) {
      setEditing(false);
      setValue(room.name);
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/rooms/${room.id}`, { name });
      toast.success(t('dash.rooms.renamed'));
      setEditing(false);
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          autoFocus
          value={value}
          maxLength={80}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setEditing(false);
              setValue(room.name);
            }
          }}
          className="h-8 min-w-0 flex-1 rounded-lg border border-brand-300 bg-card px-2 text-[14px] font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />
        <button type="submit" disabled={saving} className="rounded-lg p-1.5 text-brand-600 hover:bg-brand-50 disabled:opacity-50" aria-label={t('common.save')}>
          <Check className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setEditing(false);
            setValue(room.name);
          }}
          className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"
          aria-label={t('common.cancel')}
        >
          <X className="h-4 w-4" />
        </button>
      </form>
    );
  }

  return (
    <div className="group/name flex min-w-0 items-center gap-1.5">
      <p className="truncate text-[15px] font-bold text-gray-900">{room.name}</p>
      {canEdit ? (
        <button
          onClick={() => {
            setValue(room.name);
            setEditing(true);
          }}
          className="shrink-0 rounded-md p-1 text-gray-300 transition-colors hover:bg-gray-100 hover:text-brand-600 group-hover/name:text-gray-500"
          aria-label={t('dash.rooms.rename')}
          title={t('dash.rooms.rename')}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}