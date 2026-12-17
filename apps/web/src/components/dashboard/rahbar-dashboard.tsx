'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { BookOpen, ChevronDown, FolderOpen, GraduationCap, Megaphone, TrendingDown, TrendingUp, UserRound, Users, Wallet } from 'lucide-react';
import { formatCurrency, formatNumber, groupColorOf } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Card, ErrorState, Skeleton } from '@/components/ui';
import { RadialGauge } from '@/components/dashboard/section-style';
import { LeadSourceStack, LeadStatusBlock, type LeadSourceRow, type LeadStageRow } from '@/components/dashboard/lead-overview';
import { FitText } from '@/components/fit-text';

interface GroupRow {
  id: string;
  name: string;
  color: string | null;
  course: string;
  teacher: string | null;
  status: string;
  students: number;
  max: number | null;
}

interface Finance {
  balance: number;
  byMethod: { method: string; amount: number }[];
  income: { month: number; students: number; other: number; bySource: { source: string; amount: number }[] };
  expense: { month: number; byCategory: { id: string; name: string; color: string | null; amount: number }[] } | null;
}

interface RahbarData {
  finance: Finance | null;
  work: { start: string; end: string; lessonMinutes: number; slotsPerDay: number };
  students: {
    total: number;
    frozen: number;
    capacity: number;
    percent: number;
    freeSeats: number;
    rooms: number;
    roomsWithoutCapacity: number;
    groups: GroupRow[];
  };
  leads: { total: number; byStatus: Record<string, number>; inProgress: number; conversionPercent: number; needed: number; toFind: number; percent: number };
  courses: { total: number; active: number; items: { id: string; name: string; status: string; groups: number }[] };
  groups: { total: number; recruiting: number; active: number; maxGroups: number; percent: number; items: GroupRow[] };
  teachers: { total: number; items: { id: string; fullName: string; subjects: string[]; groups: number }[] };
}

type Key = 'students' | 'leads' | 'courses' | 'groups' | 'teachers' | 'cash' | 'income' | 'expense';

interface CardDef {
  key: Key;
  label: string;
  icon: ReactNode;
  tone: string;
  value: number;
  sub: string;
  percent?: number;
  negative?: boolean;
}

/** Loading bar with a percentage. */
function Meter({ percent, tone = 'bg-brand-500' }: { percent: number; tone?: string }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx('h-full rounded-full transition-all duration-500', tone)} style={{ width: `${Math.max(2, Math.min(100, percent))}%` }} />
    </div>
  );
}

function BigMeter({ percent, title, caption }: { percent: number; title: string; caption?: string }) {
  return (
    <div>
      <div className="mb-1.5 flex items-end justify-between gap-3">
        <p className="text-sm font-semibold text-gray-900">{title}</p>
        <p className="text-2xl font-bold tabular-nums text-brand-600">{percent}%</p>
      </div>
      <Meter percent={percent} />
      {caption ? <p className="mt-2 text-xs text-gray-500">{caption}</p> : null}
    </div>
  );
}

/** Every section wears the centre's colour. */
const SECTION_HUE: Record<Key, string> = {
  cash: 'brand',
  income: 'brand',
  expense: 'brand',
  students: 'brand',
  leads: 'brand',
  courses: 'brand',
  groups: 'brand',
  teachers: 'brand',
};

/** A large round icon, for sections that have no percentage. */
function Orb({ hue, children }: { hue: string; children: ReactNode }) {
  const color = (step: number, alpha = 1) => `rgb(var(--c-${hue}-${step}) / ${alpha})`;
  return (
    <span aria-hidden className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center">
      <span
        className="icon-chip flex h-16 w-16 items-center justify-center rounded-full border bg-card/70 [&>svg]:h-7 [&>svg]:w-7"
        style={{ color: color(600), borderColor: color(500, 0.35) }}
      >
        {children}
      </span>
    </span>
  );
}

export function RahbarDashboard() {
  const { t, tEnum } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<RahbarData>('/dashboard/rahbar');
  const [open, setOpen] = useState<Key | null>(null);
  const router = useRouter();
  // channels for the Leadlar card's pop-up, stages for the block under the cards
  const channels = useApiQuery<{ sources: LeadSourceRow[]; stages: LeadStageRow[] }>('/leads/overview');
  const rowRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const cardEls = useRef<Partial<Record<Key, HTMLDivElement | null>>>({});
  // The pop-up is fixed to the viewport, so opening it never makes the page longer or scrolls it.
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number; maxH: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const el = cardEls.current[open];
      if (!el) return;
      const r = el.getBoundingClientRect();
      // lists need more room than a fifth of the row
      const width = Math.max(r.width, open === 'leads' ? 360 : 340);
      const below = window.innerHeight - r.bottom - 24;
      const above = r.top - 24;
      // Cards at the bottom of the screen have no room underneath: their pop-up opens upwards.
      const up = below < 260 && above > below;
      setPos({
        ...(up ? { bottom: window.innerHeight - r.top + 8 } : { top: r.bottom + 8 }),
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 24)),
        width,
        maxH: Math.max(160, up ? above : below),
      });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, data]);

  // Close the pop-up when clicking elsewhere or pressing Esc
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rowRef.current && !rowRef.current.contains(t) && !popRef.current?.contains(t)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const toggle = (k: Key) => setOpen((cur) => (cur === k ? null : k));

  if (error && !data) return <Card><ErrorState message={error} onRetry={refetch} /></Card>;

  const cards: CardDef[] = data
    ? [
        {
          key: 'students',
          label: t('nav.students'),
          icon: <GraduationCap className="h-5 w-5" />,
          tone: 'bg-brand-50 text-brand-600',
          value: data.students.total,
          sub: data.students.capacity ? t('rd.sub.students', { p: data.students.percent }) : t('rd.short.capacity'),
          percent: data.students.capacity ? data.students.percent : 0,
        },
        {
          key: 'leads',
          label: t('nav.leads'),
          icon: <Megaphone className="h-5 w-5" />,
          tone: 'bg-sky-50 text-sky-600',
          value: data.leads.total,
          sub: data.leads.needed ? t('rd.sub.leads', { p: data.leads.percent }) : data.students.capacity ? t('rd.leadsEnough') : t('rd.short.capacity'),
          percent: data.leads.needed ? data.leads.percent : data.students.capacity ? 100 : 0,
        },
        {
          key: 'groups',
          label: t('nav.groups'),
          icon: <Users className="h-5 w-5" />,
          tone: 'bg-amber-50 text-amber-600',
          value: data.groups.total,
          sub: data.groups.maxGroups ? t('rd.sub.groups', { p: data.groups.percent }) : t('rd.short.rooms'),
          percent: data.groups.maxGroups ? data.groups.percent : 0,
        },
        {
          key: 'courses',
          label: t('nav.courses'),
          icon: <FolderOpen className="h-5 w-5" />,
          tone: 'bg-violet-50 text-violet-600',
          value: data.courses.total,
          sub: t('rd.sub.courses', { n: data.courses.active }),
        },
        {
          key: 'teachers',
          label: t('nav.teachers'),
          icon: <UserRound className="h-5 w-5" />,
          tone: 'bg-pink-50 text-pink-600',
          value: data.teachers.total,
          sub: t('rd.sub.teachers'),
        },
      ]
    : [];

  const fin = data?.finance ?? null;
  const moneyCards: CardDef[] = fin
    ? [
        { key: 'cash', label: t('rd.cash'), icon: <Wallet className="h-4 w-4" />, tone: '', value: fin.balance, sub: t('rd.cash.sub'), negative: fin.balance < 0 },
        { key: 'income', label: t('rd.income'), icon: <TrendingUp className="h-4 w-4" />, tone: '', value: fin.income.month, sub: t('rd.income.sub') },
        ...(fin.expense ? [{ key: 'expense' as Key, label: t('rd.expense'), icon: <TrendingDown className="h-4 w-4" />, tone: '', value: fin.expense.month, sub: t('rd.expense.sub') }] : []),
      ]
    : [];

  return (
    <div>
      <div ref={rowRef} className="flex flex-col gap-5">
        {data?.finance ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">{moneyCards.map((c) => renderCard(c, true))}</div>
        ) : null}

        {/* The centre's five sections stand in one row */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-6 md:[&>*]:col-span-2 md:[&>*:nth-child(n+4)]:col-span-3 xl:grid-cols-5 xl:gap-4 xl:[&>*]:!col-span-1 2xl:gap-5">
          {loading && !data
            ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-3xl" />)
            : cards.map((c) => renderCard(c))}
        </div>

      </div>

      {channels.data ? <LeadStatusBlock className="mt-5" rows={channels.data.stages} onShowAll={(status) => router.push(`/leads?status=${status}`)} /> : null}
    </div>
  );

  function renderCard(c: CardDef, money = false) {
    const active = open === c.key;
    const hue = SECTION_HUE[c.key];
    const tint = (step: number, alpha: number) => `rgb(var(--c-${hue}-${step}) / ${alpha})`;
    return (
      <div key={c.key} ref={(el) => { cardEls.current[c.key] = el; }} className="relative h-full min-w-0">
        <button
          type="button"
          onClick={() => toggle(c.key)}
          aria-expanded={active}
          className={clsx(
            'relative flex h-full w-full flex-col overflow-hidden rounded-3xl border bg-card text-left shadow-card transition-all hover:-translate-y-0.5',
            money ? 'p-4 xl:p-5' : 'p-3 2xl:px-4',
            active && 'ring-2'
          )}
          // the open card is edged in its section's colour
          style={{
            borderColor: active ? tint(500, 0.7) : undefined,
            ['--tw-ring-color' as string]: tint(500, 0.35),
          }}
        >

          {/* head: icon + name, round open button */}
          <span className="relative flex w-full items-center justify-between gap-2">
            <span className={clsx('flex min-w-0 items-center', money ? 'gap-3' : 'gap-2 2xl:gap-3')}>
              <span
                className="icon-chip flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-card/70"
                style={{ color: tint(600, 1), borderColor: tint(500, 0.35) }}
              >
                {c.icon}
              </span>
              <span className="truncate text-sm font-semibold text-gray-900 xl:text-[15px]">{c.label}</span>
            </span>
            {/* on narrower screens the five cards drop the round button so their names fit */}
            <span className={clsx('h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gray-200 text-gray-600', money ? 'flex' : 'hidden 2xl:flex')}>
              <ChevronDown className={clsx('h-4 w-4 transition-transform', active && 'rotate-180')} />
            </span>
          </span>

          {/* number (and ring or ball) on one line, the note under them across the whole card */}
          <span className={clsx('relative flex w-full flex-1 flex-col justify-end', money ? 'mt-4 gap-3' : 'mt-1 gap-1.5')}>
            <span className={clsx('flex w-full justify-between gap-2', money ? 'items-end' : 'items-center')}>
              <FitText
                min={16}
                className={clsx(
                  'flex-1 font-extrabold leading-none tracking-tight tabular-nums',
                  money ? 'text-4xl' : 'text-6xl',
                  c.negative ? 'text-red-600' : 'text-gray-900'
                )}
              >
                {money ? (c.value < 0 ? '−' : '') + formatNumber(Math.abs(c.value)) : c.value}
                {money ? <span className="ml-1.5 text-[0.47em] font-medium text-gray-400">so‘m</span> : null}
              </FitText>
              {money ? null : c.percent !== undefined ? <RadialGauge percent={c.percent} hue={hue} size="h-[72px] w-[72px]" /> : <Orb hue={hue}>{c.icon}</Orb>}
            </span>
            <span title={c.sub} className="block w-fit max-w-full truncate rounded-2xl bg-gray-100 px-2.5 py-1 text-[11px] font-medium leading-snug text-gray-600">{c.sub}</span>
          </span>
        </button>
        {/* Pop-up that drops down under this card only */}
        {data && active && pos ? (
          <div
            ref={popRef}
            style={{ top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width, maxHeight: pos.maxH }}
            className={clsx('fixed z-30 overflow-y-auto rounded-3xl border border-white/80 bg-card/95 shadow-popover backdrop-blur-xl', open === 'leads' ? 'p-2' : 'p-4')}
          >
            {open === 'students' ? <StudentsPanel d={data} /> : null}
            {open === 'leads' && channels.data ? (
              <LeadSourceStack rows={channels.data.sources} onPick={(source) => router.push(`/leads?source=${source}`)} />
            ) : null}
            {open === 'courses' ? <CoursesPanel d={data} /> : null}
            {open === 'groups' ? <GroupsPanel d={data} /> : null}
            {open === 'teachers' ? <TeachersPanel d={data} /> : null}
            {open === 'cash' && data.finance ? <CashPanel f={data.finance} /> : null}
            {open === 'income' && data.finance ? <IncomePanel f={data.finance} /> : null}
            {open === 'expense' && data.finance?.expense ? <ExpensePanel f={data.finance} /> : null}
          </div>
        ) : null}
      </div>
    );
  }

  function Row({ label, value, dot, strong }: { label: string; value: number; dot?: string | null; strong?: boolean }) {
    return (
      <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
        <span className="flex min-w-0 items-center gap-2 text-gray-800">
          {dot !== undefined ? <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: dot ?? '#9ca3af' }} /> : null}
          <span className={clsx('truncate', strong ? 'font-semibold text-gray-900' : 'font-medium')}>{label}</span>
        </span>
        <span className={clsx('shrink-0 font-semibold tabular-nums', value < 0 ? 'text-red-600' : 'text-gray-900')}>{formatCurrency(value)}</span>
      </li>
    );
  }

  function CashPanel({ f }: { f: Finance }) {
    const net = f.income.month - (f.expense?.month ?? 0);
    return (
      <div className="space-y-4">
        <div>
          <p className="mb-1 text-sm font-semibold text-gray-900">{t('rd.cash.byMethod')}</p>
          <ul className="divide-y divide-gray-100">
            {f.byMethod.filter((m) => m.amount !== 0 || m.method === 'CASH').map((m) => (
              <Row key={m.method} label={tEnum('paymentMethod', m.method)} value={m.amount} />
            ))}
          </ul>
        </div>
        <ul className="border-t border-gray-100 pt-1">
          <Row label={t('rd.net')} value={net} strong />
        </ul>
      </div>
    );
  }

  function IncomePanel({ f }: { f: Finance }) {
    const rows = [
      { key: 'STUDENT', amount: f.income.students },
      ...f.income.bySource.map((r) => ({ key: r.source, amount: r.amount })),
    ].filter((r) => r.amount > 0);
    return (
      <div>
        <p className="mb-1 text-sm font-semibold text-gray-900">{t('rd.income.by')}</p>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400">{t('rd.money.none')}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((r) => (
              <Row key={r.key} label={t(`income.source.${r.key}`)} value={r.amount} />
            ))}
          </ul>
        )}
      </div>
    );
  }

  function ExpensePanel({ f }: { f: Finance }) {
    const rows = f.expense?.byCategory ?? [];
    return (
      <div>
        <p className="mb-1 text-sm font-semibold text-gray-900">{t('rd.expense.by')}</p>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400">{t('rd.money.none')}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((r) => (
              <Row key={r.id} label={r.name} value={r.amount} dot={r.color} />
            ))}
          </ul>
        )}
      </div>
    );
  }

  function StudentsPanel({ d }: { d: RahbarData }) {
    const s = d.students;
    return (
      <div className="space-y-5">
        {s.capacity > 0 ? (
          <BigMeter
            percent={s.percent}
            title={`${t('rd.capacity')}: ${t('rd.studentsOf', { n: s.total, cap: s.capacity })}`}
            caption={`${t('rd.capacityHint', { rooms: s.rooms, slots: d.work.slotsPerDay, from: d.work.start, to: d.work.end, h: +(d.work.lessonMinutes / 60).toFixed(1) })} · ${t('rd.free', { n: s.freeSeats })}`}
          />
        ) : (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {t('rd.noCapacity')}{' '}
            <Link href="/settings/rooms" className="font-semibold underline">
              {t('rd.noCapacityLink')}
            </Link>
          </p>
        )}
        {s.capacity > 0 && s.roomsWithoutCapacity > 0 ? (
          <p className="text-xs text-amber-700">
            {t('rd.roomsNoCap', { n: s.roomsWithoutCapacity })} ·{' '}
            <Link href="/settings/rooms" className="font-semibold underline">
              {t('rd.noCapacityLink')}
            </Link>
          </p>
        ) : null}
        {s.frozen > 0 ? <p className="text-xs text-gray-500">{t('rd.frozen', { n: s.frozen })}</p> : null}

        <div>
          <p className="mb-2 text-sm font-semibold text-gray-900">{t('rd.byGroup')}</p>
          <GroupList rows={s.groups} />
        </div>
      </div>
    );
  }

  function CoursesPanel({ d }: { d: RahbarData }) {
    return (
      <div>
        <p className="mb-2 text-sm font-semibold text-gray-900">{t('rd.coursesList')}</p>
        {d.courses.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400">{t('common.none')}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {d.courses.items.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-gray-800">
                  <BookOpen className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="truncate font-medium">{c.name}</span>
                  {c.status !== 'ACTIVE' ? <span className="rounded bg-gray-100 px-1.5 text-[10px] text-gray-500">{tEnum('courseStatus', c.status)}</span> : null}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-gray-900">{t('rd.groupsCount', { n: c.groups })}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  function GroupsPanel({ d }: { d: RahbarData }) {
    const g = d.groups;
    return (
      <div className="space-y-5">
        {g.maxGroups > 0 ? (
          <BigMeter
            percent={g.percent}
            title={`${t('rd.groupsOpened')}: ${g.total} / ${g.maxGroups}`}
            caption={`${t('rd.groupsHint', { max: g.maxGroups, rooms: d.students.rooms, slots: d.work.slotsPerDay })} ${t('rd.groupsActive', { n: g.active })} · ${t('rd.groupsRecruiting', { n: g.recruiting })}`}
          />
        ) : (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {t('rd.noRooms')}{' '}
            <Link href="/settings/rooms" className="font-semibold underline">
              {t('rd.noCapacityLink')}
            </Link>
          </p>
        )}
        <GroupList rows={g.items} />
      </div>
    );
  }

  function TeachersPanel({ d }: { d: RahbarData }) {
    return (
      <div>
        <p className="mb-2 text-sm font-semibold text-gray-900">{t('rd.teachersList')}</p>
        {d.teachers.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400">{t('common.none')}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {d.teachers.items.map((tc) => (
              <li key={tc.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-gray-900">{tc.fullName}</span>
                  <span className="block truncate text-xs text-gray-500">{tc.subjects.length ? tc.subjects.join(', ') : t('rd.noSubject')}</span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-gray-600">{t('rd.groupsCount', { n: tc.groups })}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  function GroupList({ rows }: { rows: GroupRow[] }) {
    if (rows.length === 0) return <p className="py-6 text-center text-sm text-gray-400">{t('rd.noGroups')}</p>;
    return (
      <ul className="divide-y divide-gray-100">
        {rows.map((g) => (
          <li key={g.id} className="py-2.5">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: groupColorOf(g) }} />
                <span className="truncate text-[13px] font-medium text-gray-900" title={g.course}>{g.name}</span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-gray-900">
                {g.max ? `${g.students} / ${g.max}` : t('rd.people', { n: g.students })}
              </span>
            </div>
            {g.max ? (
              <div className="mt-1.5">
                <Meter percent={(g.students / g.max) * 100} tone={g.students >= g.max ? 'bg-amber-500' : 'bg-brand-500'} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    );
  }
}
